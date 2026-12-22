import { Refusal, type Artboard, type CanvasInk, type CanvasInteraction, type CanvasMode, type Bounds, type Layer } from '@sanaa/contracts';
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
  // Selection and camera belong to the open workspace, not the document's undo history.
  const views = new Map<string, CanvasInteraction>();
  const key = (ref: BoardRef) => ref.documentId + '/' + ref.artboardId;
  const read = (ref: BoardRef) => views.get(key(ref)) ?? initial;
  // Views of artboards this document no longer has are dropped, so they do not pile up.
  const prune = ({ id, pages }: Awaited<ReturnType<typeof get>>) => {
    const live = new Set(pages.flatMap(page => page.artboards.map(board => key({ documentId: id, artboardId: board.id }))));
    for (const held of views.keys()) if (held.startsWith(id + '/') && !live.has(held)) views.delete(held);
  };
  async function getInteraction(ref: BoardRef) {
    const document = await get(ref.documentId);
    prune(document);
    const board = requireBoard(document, ref.artboardId);
    const view = read(ref);
    return { ...view, selection: view.selection.filter(id => board.layers.some(layer => layer.id === id)) };
  }
  async function setInteraction(ref: BoardRef & Partial<CanvasInteraction>) {
    const current = await getInteraction(ref);
    const board = requireBoard(await get(ref.documentId), ref.artboardId);
    const selection = ref.selection ?? current.selection;
    if (selection.some(id => !board.layers.some(layer => layer.id === id))) throw new Refusal('not_found', 'A selected layer no longer exists.');
    const next = { selection: [...new Set(selection)], viewport: ref.viewport ?? current.viewport, sketchTool: ref.sketchTool ?? current.sketchTool };
    views.set(key(ref), next);
    return next;
  }
  return {
    getInteraction, setInteraction,
    async selectAll(ref: BoardRef) {
      const board = requireBoard(await get(ref.documentId), ref.artboardId);
      const ids = board.layers.filter(layer => selectable(board, layer)).map(layer => layer.id);
      return setInteraction({ ...ref, selection: ids });
    },
    async marquee(ref: BoardRef & { box: Bounds; additive: boolean }) {
      const engine = createProjectedEngine({ onIntent: () => undefined });
      const scene = engine.render({ document: await get(ref.documentId), artboardId: ref.artboardId });
      const ids = scene.layers.filter(view => !view.locked && enclosed(ref.box, outline(view))).map(view => view.layer.id);
      const prior = ref.additive ? (await getInteraction(ref)).selection : [];
      return setInteraction({ ...ref, selection: [...new Set([...prior, ...ids])] });
    },
    async hit(ref: BoardRef & { x: number; y: number }) {
      const engine = createProjectedEngine({ onIntent: () => undefined });
      engine.render({ document: await get(ref.documentId), artboardId: ref.artboardId });
      const id = engine.hitTest(ref);
      return id ? { id, bounds: engine.bounds(id) } : null;
    },
  };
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
  if (d.length > 32_768) throw new Refusal('invalid_input', 'Split this long stroke into smaller strokes.');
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
