import { pathDataLimit, Refusal, type Artboard, type CanvasDocument, type CanvasInk, type CanvasInteraction, type CanvasMode, type Bounds, type Layer } from '@sanaa/contracts';
import { appendLayers, requireBoard, type BoardRef, type Change, type Edit } from './edit.js';
import type { CanvasDeps, VectorOperation } from './ports.js';
import type { createMutator } from './edit.js';
import { effectiveFlags, editable } from './layer-state.js';
import { createProjectedEngine, outline } from './engine.js';

const initial: CanvasInteraction = { selection: [], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' };

export function engineEdits(deps: CanvasDeps, mutate: ReturnType<typeof createMutator>) {
  return {
    engines: () => deps.engines,
    engineSet(input: { documentId: string; revision: number; mode?: CanvasMode; engine?: string }) {
      return mutate(input, doc => {
        const mode = input.mode ?? doc.mode ?? 'design';
        const engine = input.engine ?? deps.engines.defaults[mode];
        if (!deps.engines.options.some(item => item.id === engine && item.modes.includes(mode))) {
          throw new Refusal('invalid_input', 'Choose an installed engine that supports this canvas mode.');
        }
        Object.assign(doc, { engine, mode });
      }, 'engine.set');
    },
  };
}

export function interactionEdits(get: Parameters<typeof createMutator>[1]) {
  const views = interactionViews();
  async function load(ref: BoardRef) {
    const document = await get(ref.documentId);
    views.prune(document);
    return { document, board: requireBoard(document, ref.artboardId) };
  }
  return {
    async getInteraction(ref: ViewRef) {
      const { board } = await load(ref);
      return views.read(ref, board);
    },
    async setInteraction(ref: ViewRef & Partial<CanvasInteraction>) {
      const { board } = await load(ref);
      return views.write(ref, board, ref);
    },
    async selectAll(ref: ViewRef) {
      const { board } = await load(ref);
      const selection = board.layers.filter(layer => selectable(board, layer)).map(layer => layer.id);
      return views.write(ref, board, { selection });
    },
    async marquee(ref: ViewRef & { box: Bounds; additive: boolean }) {
      const { document, board } = await load(ref);
      const engine = createProjectedEngine({ onIntent: () => undefined });
      const scene = engine.render({ document, artboardId: ref.artboardId });
      const ids = scene.layers.filter(view => !view.locked && enclosed(ref.box, outline(view))).map(view => view.layer.id);
      const prior = ref.additive ? views.read(ref, board).selection : [];
      return views.write(ref, board, { selection: [...prior, ...ids] });
    },
    async hit(ref: BoardRef & { x: number; y: number }) {
      const engine = createProjectedEngine({ onIntent: () => undefined });
      engine.render({ document: await get(ref.documentId), artboardId: ref.artboardId });
      const id = engine.hitTest(ref);
      return id ? { id, bounds: engine.bounds(id) } : null;
    },
  };
}

type ViewRef = BoardRef & { view?: string };
type BoardViews = { last?: string; states: Map<string | undefined, CanvasInteraction> };
const maxViewsPerBoard = 16;

function interactionViews() {
  // Workspace state lives outside document history. Map order tracks view recency.
  const boards = new Map<string, BoardViews>();
  const key = (ref: BoardRef) => ref.documentId + '/' + ref.artboardId;
  function boardViews(ref: BoardRef): BoardViews {
    const id = key(ref);
    const views = boards.get(id) ?? { states: new Map() };
    boards.set(id, views);
    return views;
  }
  function read(ref: ViewRef, board: Artboard) {
    const { last, states } = boardViews(ref);
    const id = ref.view ?? last;
    const existing = states.get(id);
    const current = existing ?? states.get(last) ?? initial;
    // A new tab uses the last view as its starting point, so that view has just been read too.
    if (!existing && states.has(last)) rememberView(states, last, current);
    const view = { ...current, selection: existingSelection(board, current.selection) };
    rememberView(states, id, existing ?? view);
    return view;
  }
  return {
    read,
    write(ref: ViewRef, board: Artboard, changes: Partial<CanvasInteraction>) {
      const selection = changes.selection;
      if (selection && existingSelection(board, selection).length !== selection.length) {
        throw new Refusal('not_found', 'A selected layer no longer exists.');
      }
      const current = read(ref, board);
      const views = boardViews(ref);
      const changed = changesInteraction(changes);
      if (!changed || views.last === undefined) views.last = ref.view ?? views.last;
      // A focus claim preserves IDs that undo can bring back.
      if (!changed) return current;
      const next = changedInteraction(current, changes);
      rememberView(views.states, ref.view ?? views.last, next);
      return next;
    },
    prune({ id, pages }: CanvasDocument) {
      const live = new Set(pages.flatMap(page => page.artboards.map(board => key({ documentId: id, artboardId: board.id }))));
      for (const held of boards.keys()) if (held.startsWith(id + '/') && !live.has(held)) boards.delete(held);
    },
  };
}

function changedInteraction(current: CanvasInteraction, { selection, viewport, sketchTool }: Partial<CanvasInteraction>): CanvasInteraction {
  return { selection: [...new Set(selection ?? current.selection)], viewport: viewport ?? current.viewport, sketchTool: sketchTool ?? current.sketchTool };
}

function changesInteraction({ selection, viewport, sketchTool }: Partial<CanvasInteraction>) {
  return selection !== undefined || viewport !== undefined || sketchTool !== undefined;
}

function rememberView(states: BoardViews['states'], id: string | undefined, view: CanvasInteraction) {
  states.delete(id);
  states.set(id, view);
  if (states.size > maxViewsPerBoard) states.delete(states.keys().next().value);
}

function existingSelection(board: Artboard, selection: string[]) {
  const ids = new Set(board.layers.map(layer => layer.id));
  return selection.filter(id => ids.has(id));
}

function selectable(board: Artboard, layer: Layer) {
  const { hidden, locked } = effectiveFlags(board, layer);
  return !hidden && !locked;
}

function enclosed(outer: Bounds, inner: Bounds) {
  return inner.x >= outer.x && inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

function inkLayer(input: CanvasInk, board: Artboard): Layer {
  const width = input.bounds.width * board.width, height = input.bounds.height * board.height;
  const d = input.points.map(([x, y], index) => (index ? 'L' : 'M') + (x * width).toFixed(3) + ' ' + (y * height).toFixed(3)).join('');
  if (d.length > pathDataLimit) throw new Refusal('invalid_input', 'Split this long stroke into smaller strokes.');
  return { id: input.id, parentId: null, name: 'Ink stroke', bounds: input.bounds, rotation: input.rotation,
    content: { kind: 'path', d, ink: input.points, viewBox: { x: 0, y: 0, width, height },
      fill: null, stroke: '#202126', strokeWidth: 2.5 } };
}

export function directEdits(mutate: Edit) {
  return {
    ink(input: Change & { strokes: CanvasInk[]; remove: string[] }) {
      return mutate(input, board => {
        const targets = new Set(input.remove);
        for (const id of targets) {
          const layer = editable(board, id);
          if (layer.content.kind !== 'path' || !layer.content.ink) throw new Refusal('invalid_input', 'The eraser only removes sketch ink.');
        }
        board.layers = board.layers.filter(layer => !targets.has(layer.id));
        appendLayers(board, input.strokes.map(stroke => inkLayer(stroke, board)));
      }, 'ink.edit');
    },
  };
}

export function vectorEdits(deps: CanvasDeps, mutate: Edit) {
  return {
    async importSvg(input: Change & { svg: string; name: string }) {
      let skipped: readonly string[] = [];
      const document = await mutate(input, board => {
        const result = deps.vector.importSvg({ svg: input.svg, artboard: board });
        skipped = result.skipped;
        const ids = result.layers.map(() => deps.nextId());
        appendLayers(board, result.layers.map(({ parent, ...layer }, index) => ({
          ...layer, id: ids[index]!, name: (index + 1) + '. ' + input.name.slice(0, 150),
          parentId: parent === null ? null : ids[parent]!,
        })));
      }, 'svg.import');
      return { document, skipped };
    },
    boolean(input: Change & { left: string; right: string; id: string }, options: { operation: VectorOperation }) {
      return mutate(input, board => {
        const left = editable(board, input.left);
        const right = editable(board, input.right);
        if (left === right || left.parentId || right.parentId) throw new Refusal('invalid_input', 'Choose two different top-level layers.');
        const result = deps.vector.combine({ ...options, left, right, artboard: board });
        if (!result) throw new Refusal('invalid_input', 'This operation would produce an empty path.');
        const remaining = board.layers.filter(layer => layer !== right);
        board.layers = remaining.filter(layer => layer !== left);
        appendLayers(board, [{ ...result, id: input.id, name: left.name, parentId: null, rotation: 0 }]);
        const newLayer = board.layers.pop()!;
        board.layers.splice(remaining.indexOf(left), 0, newLayer);
      }, 'path.boolean');
    },
  };
}
