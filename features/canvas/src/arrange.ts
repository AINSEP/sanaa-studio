import { Refusal, type Artboard, type Layer } from '@sanaa/contracts';
import { editable, withDescendants } from './layer-state.js';
import type { z } from 'zod';
import type { arrangeMode } from './editor-inputs.js';

type Mode = z.infer<typeof arrangeMode>;
type Axis = 'x' | 'y';
const size = (axis: Axis) => axis === 'x' ? 'width' : 'height';

export function translate(board: Artboard, ids: readonly string[], delta: { x: number; y: number }) {
  const layers = withDescendants(board, ids);
  for (const id of ids) editable(board, id);
  // Clamp the common delta, not each layer, so the selection retains its spacing.
  for (const axis of ['x', 'y'] as const) {
    const from = Math.min(...layers.map(layer => layer.bounds[axis]));
    const to = Math.max(...layers.map(layer => layer.bounds[axis] + layer.bounds[size(axis)]));
    const step = Math.max(-from, Math.min(1 - to, delta[axis]));
    if (step === 0) continue;
    for (const layer of layers) editable(board, layer.id).bounds[axis] += step;
  }
}

export function arrange(board: Artboard, input: { ids: readonly string[]; mode: Mode }) {
  const layers = [...new Set(input.ids)].map(id => editable(board, id));
  const distribution = input.mode.startsWith('distribute');
  if (layers.length < (distribution ? 3 : 2) || new Set(layers.map(layer => layer.parentId)).size !== 1) {
    throw new Refusal('invalid_input', 'Choose layers with the same parent. Align needs two layers and distribute needs three.');
  }
  const axis = /left|right|center|horizontal/.test(input.mode) ? 'x' : 'y';
  const points = distribution ? distributed(layers, axis) : aligned(layers, { axis, mode: input.mode });
  for (const [layer, point] of points) translate(board, [layer.id], { x: 0, y: 0, [axis]: point - layer.bounds[axis] });
}

function aligned(layers: Layer[], input: { axis: Axis; mode: Mode }) {
  const { axis, mode } = input;
  const end = /right|bottom/.test(mode);
  const middle = /center|middle/.test(mode);
  const min = Math.min(...layers.map(layer => layer.bounds[axis]));
  const max = Math.max(...layers.map(layer => layer.bounds[axis] + layer.bounds[size(axis)]));
  const at = middle ? (min + max) / 2 : end ? max : min;
  return layers.map(layer => [layer, at - layer.bounds[size(axis)] * (middle ? 0.5 : Number(end))] as const);
}

function distributed(layers: Layer[], axis: Axis) {
  const sorted = [...layers].sort((a, b) => a.bounds[axis] - b.bounds[axis]);
  let cursor = sorted[0]!.bounds[axis];
  const extent = Math.max(...layers.map(layer => layer.bounds[axis] + layer.bounds[size(axis)]));
  const space = extent - cursor;
  const gap = (space - sorted.reduce((sum, layer) => sum + layer.bounds[size(axis)], 0)) / (sorted.length - 1);
  return sorted.map(layer => {
    const point = cursor;
    cursor += layer.bounds[size(axis)] + gap;
    return [layer, point] as const;
  });
}
