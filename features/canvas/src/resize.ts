import { canvasResizeSizes, Refusal, type Artboard, type CanvasResizePreset, type Layer } from '@sanaa/contracts';
import { requireBoard, type Change, type createMutator } from './edit.js';

type Size = { width: number; height: number };

function targetSize(input: { preset: CanvasResizePreset; width?: number; height?: number }): Size {
  if (input.preset !== 'custom') return canvasResizeSizes[input.preset];
  if (input.width === undefined || input.height === undefined) throw new Refusal('invalid_input', 'A custom resize needs a width and height.');
  return { width: input.width, height: input.height };
}

type Placement = { start: number; length: number; source: number; target: number; offset: number; scale: number };

/** Scale the layer box, centre it in the target and keep boxes flush with a source edge pinned to that edge. */
function place({ start, length, source, target, offset, scale }: Placement) {
  const scaled = length * scale;
  if (start <= 1) return 0;
  if (start + length >= source - 1) return Math.max(0, target - scaled);
  return Math.min(Math.max(0, start * scale + offset), target - scaled);
}

function scaleLayer(layer: Layer, source: Artboard, target: Size) {
  const scale = Math.min(target.width / source.width, target.height / source.height);
  const offset = { x: (target.width - source.width * scale) / 2, y: (target.height - source.height * scale) / 2 };
  const box = { x: layer.bounds.x * source.width, y: layer.bounds.y * source.height,
    width: layer.bounds.width * source.width, height: layer.bounds.height * source.height };
  const x = place({ start: box.x, length: box.width, source: source.width, target: target.width, offset: offset.x, scale });
  const y = place({ start: box.y, length: box.height, source: source.height, target: target.height, offset: offset.y, scale });
  const width = Math.min(1, box.width * scale / target.width);
  const height = Math.min(1, box.height * scale / target.height);
  layer.bounds = { x: Math.min(Math.max(0, x / target.width), 1 - width), y: Math.min(Math.max(0, y / target.height), 1 - height), width, height };
}

export function resizeActions(deps: { mutate: ReturnType<typeof createMutator>; nextId(): string }) {
  return {
    resizeCopy(input: Change & { preset: CanvasResizePreset; width?: number; height?: number }) {
      return deps.mutate(input, doc => {
        const source = requireBoard(doc, input.artboardId);
        const page = doc.pages.find(item => item.artboards.includes(source));
        if (!page) throw new Refusal('not_found', 'Artboard not found.');
        if (page.artboards.length >= 12) throw new Refusal('conflict', 'This page has reached its artboard limit.');
        const target = targetSize(input);
        const layers = structuredClone(source.layers);
        for (const layer of layers) scaleLayer(layer, source, target);
        page.artboards.push({ id: deps.nextId(), name: (source.name + ' · ' + input.preset).slice(0, 160), width: target.width, height: target.height, layers });
      }, 'artboard.resize_copy');
    },
  };
}
