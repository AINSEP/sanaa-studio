import { bounds, Refusal, type Artboard, type CanvasPose, type Layer } from '@sanaa/contracts';
import { rotate } from './engine.js';
import { editable, withDescendants } from './layer-state.js';
import type { z } from 'zod';
import type { arrangeMode } from './editor-inputs.js';

type Mode = z.infer<typeof arrangeMode>;
type Axis = 'x' | 'y';
type Box = CanvasPose['bounds'];
const size = (axis: Axis) => axis === 'x' ? 'width' : 'height';

/** Clamp the common delta, not each box, so the selection retains its spacing. */
function clampMove(boxes: readonly Box[], delta: { x: number; y: number }) {
  const step = (axis: Axis) => {
    const from = Math.min(...boxes.map(box => box[axis]));
    const to = Math.max(...boxes.map(box => box[axis] + box[size(axis)]));
    return Math.max(-from, Math.min(1 - to, delta[axis]));
  };
  return { x: step('x'), y: step('y') };
}

const within = (at: number, length: number) => Math.max(0, Math.min(1 - length, at));

/** Bring layers moved by one gesture back onto the artboard together. `turn` is the rotation of the frame each box is stored in. */
export function fitTogether(board: Pick<Artboard, 'width' | 'height'>, items: readonly { bounds: Box; turn: number }[]): Box[] {
  let shift = { x: 0, y: 0 };
  const stored = (turn: number) => {
    const local = rotate(shift, -turn);
    return { x: local.x / board.width, y: local.y / board.height };
  };
  for (const turn of new Set(items.map(item => item.turn))) {
    const step = clampMove(items.filter(item => item.turn === turn).map(item => item.bounds), stored(turn));
    shift = rotate({ x: step.x * board.width, y: step.y * board.height }, turn);
  }
  // The final clamp only matters for a selection too large to fit, and for rounding.
  return items.map(({ bounds, turn }) => {
    const step = stored(turn);
    return { ...bounds, x: within(bounds.x + step.x, bounds.width), y: within(bounds.y + step.y, bounds.height) };
  });
}

export function translate(board: Artboard, ids: readonly string[], delta: { x: number; y: number }) {
  const layers = withDescendants(board, ids);
  for (const id of ids) editable(board, id);
  const step = clampMove(layers.map(layer => layer.bounds), delta);
  for (const axis of ['x', 'y'] as const) {
    if (step[axis] === 0) continue;
    for (const layer of layers) editable(board, layer.id).bounds[axis] += step[axis];
  }
}

/** Place a group exactly, or refuse. Copies that already hang off the artboard keep the clamped move. */
export function moveGroup(board: Artboard, id: string, delta: { x: number; y: number }) {
  const boxes = withDescendants(board, [id]).map(layer => layer.bounds);
  const step = clampMove(boxes, delta);
  const clipped = Math.abs(step.x - delta.x) > 1e-9 || Math.abs(step.y - delta.y) > 1e-9;
  if (clipped && boxes.every(box => bounds.safeParse(box).success)) throw new Refusal('invalid_input', 'The layer would extend outside the artboard.');
  translate(board, [id], delta);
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
