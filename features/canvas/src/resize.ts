import { studioLimits } from '@sanaa/contracts';
import { canvasResizeSizes, Refusal, type Artboard, type CanvasResizePreset, type Layer, type LayerResize } from '@sanaa/contracts';
import { requireBoard, type Change, type createMutator, type Edit } from './edit.js';
import { layerBox } from './engine.js';
import { ancestors, editable } from './layer-state.js';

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

type Box = ReturnType<typeof layerBox>;

function legacyBounds(box: Box, source: Size, target: Size) {
  const scale = fitScale(source, target);
  const offset = { x: (target.width - source.width * scale) / 2, y: (target.height - source.height * scale) / 2 };
  const x = place({ start: box.x, length: box.width, source: source.width, target: target.width, offset: offset.x, scale });
  const y = place({ start: box.y, length: box.height, source: source.height, target: target.height, offset: offset.y, scale });
  const width = Math.min(1, box.width * scale / target.width);
  const height = Math.min(1, box.height * scale / target.height);
  return { x: Math.min(Math.max(0, x / target.width), 1 - width), y: Math.min(Math.max(0, y / target.height), 1 - height), width, height };
}

function fitScale(source: Size, target: Size) {
  return Math.min(target.width / source.width, target.height / source.height);
}

function isFullBleed(layer: Layer, box: Box, source: Size) {
  const { kind } = layer.content;
  return (kind === 'image' || kind === 'shape') && box.x <= 1 && box.y <= 1
    && box.x + box.width >= source.width - 1 && box.y + box.height >= source.height - 1;
}

function coverBounds(box: Box, target: Size) {
  // Cover the target even if an edge of the original was just inside the 1 px tolerance.
  const scale = Math.max(target.width / box.width, target.height / box.height);
  const width = box.width * scale / target.width, height = box.height * scale / target.height;
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

type AxisPins = [start: boolean, end: boolean, center: boolean];
function ruleAxis(axis: Omit<Placement, 'offset'> & { sizeScale: number; positionScale: number }, [near, far, center]: AxisPins) {
  const { start, length, source, target, scale, sizeScale, positionScale } = axis;
  const nearGap = start * scale;
  const farGap = (source - (start + length)) * scale;
  if (near && far) return { start: nearGap / target, length: (target - source * scale + length * scale) / target };
  const size = length * sizeScale;
  if (near) return { start: nearGap / target, length: size / target };
  if (far) return { start: (target - farGap - size) / target, length: size / target };
  const offset = center ? 0 : (start + length / 2 - source / 2) * positionScale;
  return { start: (target / 2 + offset - size / 2) / target, length: size / target };
}

function ruleBounds(box: Box, sizes: { source: Size; target: Size }, rules: LayerResize) {
  const { source, target } = sizes;
  const horizontal = target.width / source.width, vertical = target.height / source.height;
  const scale = Math.min(horizontal, vertical);
  const uniform = { fit: scale, fill: Math.max(horizontal, vertical), none: 1, stretch: scale }[rules.scale];
  const stretch = rules.scale === 'stretch';
  const { pin } = rules;
  const x = ruleAxis({
    start: box.x, length: box.width, source: source.width, target: target.width, scale,
    sizeScale: stretch ? horizontal : uniform, positionScale: stretch ? horizontal : scale,
  }, [pin.includes('left'), pin.includes('right'), pin.includes('centerX')]);
  const y = ruleAxis({
    start: box.y, length: box.height, source: source.height, target: target.height, scale,
    sizeScale: stretch ? vertical : uniform, positionScale: stretch ? vertical : scale,
  }, [pin.includes('top'), pin.includes('bottom'), pin.includes('centerY')]);
  return { x: x.start, y: y.start, width: x.length, height: y.length };
}

type ResizeSizes = { source: Artboard; target: Size };

function independentBounds(layer: Layer, box: Box, { source, target }: ResizeSizes) {
  if (layer.resize) return ruleBounds(box, { source, target }, layer.resize);
  if (isFullBleed(layer, box, source)) return coverBounds(box, target);
  return legacyBounds(box, source, target);
}

function groupAnchor(source: Artboard, layer: Layer) {
  const groups = ancestors(source, layer).filter(parent => parent.content.kind === 'group');
  return groups.find(parent => parent.resize) ?? groups.at(-1);
}

function groupedBounds(layer: Layer, group: Layer, sizes: ResizeSizes) {
  const before = group.bounds;
  const after = independentBounds(group, layerBox(sizes.source, group), sizes);
  const scaleX = after.width / before.width;
  const scaleY = after.height / before.height;
  // Descendants share artboard coordinates, so apply the group's affine map to each box.
  return {
    x: after.x + (layer.bounds.x - before.x) * scaleX,
    y: after.y + (layer.bounds.y - before.y) * scaleY,
    width: layer.bounds.width * scaleX,
    height: layer.bounds.height * scaleY,
  };
}

function scaleLayer(layer: Layer, sizes: ResizeSizes) {
  const { source, target } = sizes;
  const box = layerBox(source, layer);
  const group = layer.resize ? undefined : groupAnchor(source, layer);
  layer.bounds = group ? groupedBounds(layer, group, sizes) : independentBounds(layer, box, sizes);
  const { content } = layer;
  if (content.kind === 'text' && (layer.resize || content.fontSize !== undefined)) {
    const fontScale = group
      ? Math.min(layer.bounds.width * target.width / box.width, layer.bounds.height * target.height / box.height)
      : fitScale(source, target);
    content.fontSize = (content.fontSize ?? box.height * 0.8) * fontScale;
  }
}

export function setResizeRules(edit: Edit) {
  return (input: Change & { id: string; resize: LayerResize | null }) => edit(input, board => {
    const layer = editable(board, input.id);
    if (input.resize === null) delete layer.resize;
    else layer.resize = input.resize;
  }, 'layer.resize_rules.set');
}

function resizeCopyName(name: string, preset: CanvasResizePreset) {
  const suffix = ' · ' + preset;
  const budget = 160 - suffix.length;
  let stem = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name)) {
    if (stem.length + segment.length > budget) break;
    stem += segment;
  }
  return stem + suffix;
}

export function resizeActions(deps: { mutate: ReturnType<typeof createMutator>; nextId(): string }) {
  return {
    resizeCopy(input: Change & { preset: CanvasResizePreset; width?: number; height?: number }) {
      return deps.mutate(input, doc => {
        const source = requireBoard(doc, input.artboardId);
        const page = doc.pages.find(item => item.artboards.includes(source));
        if (!page) throw new Refusal('not_found', 'Artboard not found.');
        if (page.artboards.length >= studioLimits.canvasArtboards) throw new Refusal('conflict', 'This page has reached its artboard limit.');
        const target = targetSize(input);
        const layers = structuredClone(source.layers);
        for (const layer of layers) scaleLayer(layer, { source, target });
        page.artboards.push({ id: deps.nextId(), name: resizeCopyName(source.name, input.preset), width: target.width, height: target.height, layers });
      }, 'artboard.resize_copy');
    },
  };
}
