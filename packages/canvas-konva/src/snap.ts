import type { CanvasPoint, CanvasScene } from '@sanaa/canvas/engine';
import type { CanvasEngine } from '@sanaa/canvas/engine';
import { parentIn, type Snapshot } from './gesture.js';

type Guide = { axis: 'x' | 'y'; at: number };
type Box = { x: number; y: number; width: number; height: number };
const anchors = (start: number, size: number) => [start, start + size / 2, start + size];

function closest(moving: number[], stops: number[], tolerance: number) {
  let result: { at: number; delta: number } | undefined;
  for (const anchor of moving) for (const at of stops) {
    const delta = at - anchor;
    if (Math.abs(delta) <= tolerance && (!result || Math.abs(delta) < Math.abs(result.delta))) result = { at, delta };
  }
  return result;
}

export function snap(input: { scene: CanvasScene; engine: CanvasEngine; snapshots: readonly Snapshot[]; delta: CanvasPoint; scale: number }) {
  const { board, layers } = input.scene;
  const moving = new Set(input.snapshots.map(item => item.view.layer.id));
  const all = layers.filter(view => !moving.has(view.layer.id) && !parentIn(view, input.scene, moving) && view.layer.content.kind !== 'group');
  const boxes = all.map(view => input.engine.bounds(view.layer.id)).filter((box): box is Box => !!box);
  const selection = input.snapshots.map(item => input.engine.bounds(item.view.layer.id)).filter((box): box is Box => !!box);
  const guides: Guide[] = [];
  const delta = { ...input.delta };
  for (const [axis, size] of [['x', 'width'], ['y', 'height']] as const) {
    const stops = [...anchors(0, board[size]), ...boxes.flatMap(box => anchors(box[axis], box[size]))];
    const candidates = selection.flatMap(box => anchors(box[axis] + delta[axis], box[size]));
    const match = closest(candidates, stops, 6 / input.scale);
    if (match) { guides.push({ axis, at: match.at }); delta[axis] += match.delta; }
  }
  return { guides, delta };
}
