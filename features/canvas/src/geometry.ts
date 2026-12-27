import { bounds, Refusal, type Artboard, type Bounds } from '@sanaa/contracts';
import { ancestors } from './layer-state.js';

export const maxLayerDepth = 250;

const points = { 'top-left': [0, 0], 'top-right': [1, 0], centre: [0.5, 0.5], 'bottom-left': [0, 1], 'bottom-right': [1, 1] } as const;
export const anchorHelp = 'Coordinates are 0–1 fractions from the artboard top-left. With an anchor, left = x minus anchorX × width and top = y minus anchorY × height. Named anchors are top-left (0,0), top-right (1,0), centre (0.5,0.5), bottom-left (0,1), bottom-right (1,1). Out-of-range bounds are refused.';
export function position(input: { x: number; y: number; anchor: keyof typeof points; current: Bounds }) {
  const [dx, dy] = points[input.anchor];
  const result = bounds.safeParse({ ...input.current, x: input.x - dx * input.current.width, y: input.y - dy * input.current.height });
  if (!result.success) throw new Refusal('invalid_input', 'The layer would extend outside the artboard.');
  return result.data;
}

export function checkParent(input: { artboard: Artboard; parentId: string | null }) {
  if (input.parentId === null) return;
  const parent = input.artboard.layers.find(layer => layer.id === input.parentId);
  if (parent?.content.kind !== 'group') throw new Refusal('invalid_input', 'Choose an existing group as the parent.');
  if (ancestors(input.artboard, parent).length + 1 > maxLayerDepth) throw new Refusal('invalid_input', 'This canvas has too many nested groups.');
}

export function moveIndex<T>(items: T[], from: number, to: number) {
  if (to >= items.length) throw new Refusal('invalid_input', 'The requested z-order is outside the layer stack.');
  const result = [...items];
  const removed = result.splice(from, 1);
  result.splice(to, 0, ...removed);
  return result;
}

/**
 * The stack as it paints: each group followed by its own layers. A layer's place counts only among the
 * layers sharing its parent, so this keeps the listed order and the painted order the same. Saved boards
 * can hold a missing parent or a parent loop: those layers stand at the top level, so none is dropped.
 */
export function paintOrder<T extends { id: string; parentId: string | null }>(layers: readonly T[]) {
  const parents = new Map(layers.map(layer => [layer.id, layer.parentId]));
  const roots = layers.filter(layer => layer.parentId === null || !parents.has(layer.parentId) || looped(parents, layer.id));
  const placed = new Set<T>(roots);
  const under = (layer: T): T[] => [layer, ...layers
    .filter(child => child.parentId === layer.id && !placed.has(child) && placed.add(child)).flatMap(under)];
  return roots.flatMap(under);
}

function looped(parents: ReadonlyMap<string, string | null>, id: string) {
  const seen = new Set<string>();
  let above = parents.get(id);
  while (above && !seen.has(above)) {
    if (above === id) return true;
    seen.add(above);
    above = parents.get(above);
  }
  return false;
}
