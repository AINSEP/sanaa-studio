import { Refusal, type Artboard, type CanvasClipboard, type Layer } from '@sanaa/contracts';
import { appendLayers, type BoardRef, type Change, type Edit } from './edit.js';
import { findLayer, withDescendants } from './layer-state.js';

function cloneSet(board: Artboard, ids: readonly string[]) {
  for (const id of ids) findLayer(board, id);
  const layers = structuredClone(withDescendants(board, ids));
  const included = new Set(layers.map(layer => layer.id));
  for (const layer of layers) if (layer.parentId && !included.has(layer.parentId)) layer.parentId = null;
  return layers;
}

function insertCopies(board: Artboard, { layers, nextId }: { layers: readonly Layer[]; nextId(): string }) {
  const mapping = new Map(layers.map(layer => [layer.id, nextId()]));
  // Use one offset for the entire paste and leave edge-flush art aligned rather than distorting it.
  const dx = Math.max(0, Math.min(12 / board.width, ...layers.map(({ bounds }) => 1 - bounds.x - bounds.width)));
  const dy = Math.max(0, Math.min(12 / board.height, ...layers.map(({ bounds }) => 1 - bounds.y - bounds.height)));
  appendLayers(board, structuredClone(layers).map(layer => ({ ...layer,
    id: mapping.get(layer.id)!, parentId: mapping.get(layer.parentId ?? '') ?? null,
    bounds: { ...layer.bounds, x: layer.bounds.x + dx, y: layer.bounds.y + dy },
  })));
}

export function clipboardActions(deps: { board(input: BoardRef): Promise<Artboard>; edit: Edit; nextId(): string }) {
  // The clipboard is shared by the local Studio and its tools, not written into any project.
  let clipboard: Layer[] = [];
  return {
    clipboardGet: () => ({ count: clipboard.length }) satisfies CanvasClipboard,
    async copy(input: BoardRef & { ids: string[] }) {
      clipboard = cloneSet(await deps.board(input), input.ids);
      return { count: clipboard.length };
    },
    paste: (input: Change) => deps.edit(input, board => {
      if (!clipboard.length) throw new Refusal('not_found', 'Copy one or more layers before pasting.');
      insertCopies(board, { layers: clipboard, nextId: deps.nextId });
    }, 'layers.paste'),
    duplicate: (input: Change & { ids: string[] }) => deps.edit(input, board =>
      insertCopies(board, { layers: cloneSet(board, input.ids), nextId: deps.nextId }), 'layers.duplicate'),
  };
}
