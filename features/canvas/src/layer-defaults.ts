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

type Size = { width: number; height: number };

/** Shrinks a box, centred, so a picture keeps its own proportions. Bounds are fractions of the artboard, so both sizes are needed. */
export function fitImageBounds(box: Bounds, { image, artboard }: { image: Partial<Size>; artboard: Size }): Bounds {
  if (!image.width || !image.height) return box;
  const ratio = (image.width / image.height) * (artboard.height / artboard.width);
  const width = Math.min(box.width, box.height * ratio);
  const height = width / ratio;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

function overlaps(a: Bounds, b: Bounds) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}
