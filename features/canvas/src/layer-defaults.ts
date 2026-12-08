import type { Layer } from '@sanaa/contracts';

// These are initial document colors, not interface colors. Artwork should not change with the UI theme.
export const canvasLayerColors = { text: '#28252b', shape: '#da925f' } as const;

type Bounds = Layer['bounds'];
const slots = [0.1, 0.4, 0.7].flatMap(y => [0.1, 0.53].map(x => ({ x, y })));

export function newLayerBounds(layers: readonly Layer[], kind: Layer['content']['kind'], parentId: string | null): Bounds {
  const size = { width: 0.37, height: kind === 'text' ? 0.12 : 0.2 };
  const occupied = layers.filter(layer => !layer.hidden && layer.parentId === parentId);
  const candidates = slots.map(slot => ({ ...slot, ...size }));
  return candidates.find(candidate => occupied.every(layer => !overlaps(candidate, layer.bounds))) ?? candidates[0]!;
}

function overlaps(a: Bounds, b: Bounds) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
