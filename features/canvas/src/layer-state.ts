import { Refusal, requireFound, type Artboard, type Layer } from '@sanaa/contracts';

export function ancestors(board: Artboard, layer: Layer) {
  const chain: Layer[] = [];
  const seen = new Set([layer.id]);
  let parent = layer.parentId;
  while (parent && !seen.has(parent)) {
    const value = board.layers.find(item => item.id === parent);
    if (!value) break;
    chain.push(value);
    seen.add(value.id);
    parent = value.parentId;
  }
  return chain;
}

export function effectiveFlags(board: Artboard, layer: Layer) {
  const chain = [layer, ...ancestors(board, layer)];
  return { hidden: chain.some(item => item.hidden), locked: chain.some(item => item.locked) };
}

export function findLayer(board: Artboard, id: string) {
  return requireFound(board.layers.find(item => item.id === id), 'Layer not found.');
}

export function editable(board: Artboard, id: string) {
  const layer = findLayer(board, id);
  if (effectiveFlags(board, layer).locked) throw new Refusal('conflict', 'Unlock the layer or its parent group before editing it.');
  return layer;
}

export function withDescendants(board: Artboard, ids: readonly string[]) {
  const selected = new Set(ids);
  return board.layers.filter(layer => selected.has(layer.id) || ancestors(board, layer).some(parent => selected.has(parent.id)));
}
