import { canvasInk, pose, type Artboard, type CanvasInk, type CanvasPose } from '@sanaa/contracts';
import type { CanvasIntent } from '@sanaa/canvas/engine';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { NativeInk } from './projection.js';

const round = (value: number) => Number(value.toFixed(5));
const close = (a: number, b: number) => Math.abs(a - b) < 0.00001;
const limit = (value: number) => Math.max(0, Math.min(1, value));

function rectangle(ink: NativeInk, board: Artboard) {
  const xs = ink.points.map(point => point[0]), ys = ink.points.map(point => point[1]);
  const x = Math.min(0, ...xs), y = Math.min(0, ...ys);
  const width = Math.max(4, Math.max(0, ...xs) - x), height = Math.max(4, Math.max(0, ...ys) - y);
  const w = limit(width / board.width), h = limit(height / board.height);
  return { x, y, width, height, bounds: {
    x: Math.min(1 - w, limit((ink.x + x) / board.width)), y: Math.min(1 - h, limit((ink.y + y) / board.height)), width: w, height: h,
  } };
}

function convert(ink: NativeInk, board: Artboard) {
  const box = rectangle(ink, board);
  const stride = Math.max(1, Math.ceil((ink.points.length - 1) / 600));
  const points = ink.points.filter((_, index) => index % stride === 0 || index === ink.points.length - 1).map(([x, y]) => [
    round(limit((x - box.x) / box.width)), round(limit((y - box.y) / box.height)),
  ]);
  const degrees = ink.angle * 180 / Math.PI;
  return canvasInk.safeParse({ id: ink.id, bounds: box.bounds, points, rotation: ((degrees % 360) + 540) % 360 - 180 }).data;
}

function changes(before: NativeInk, after: NativeInk, board: Artboard) {
  const { x, y, width, height, angle } = before;
  const candidate = rectangle(after, board).bounds;
  if ([x - after.x, y - after.y, width - after.width, height - after.height, angle - after.angle].every(value => close(value, 0))) return undefined;
  return pose.safeParse({ id: after.id, bounds: candidate, rotation: (((after.angle * 180 / Math.PI) % 360) + 540) % 360 - 180 }).data;
}

function inside(ink: NativeInk, board: Artboard) {
  return ink.points.some(([x, y]) => ink.x + x >= 0 && ink.x + x <= board.width && ink.y + y >= 0 && ink.y + y <= board.height);
}

function isInk(el: ExcalidrawElement): el is NativeInk {
  return el.type === 'freedraw' && !el.isDeleted;
}

function measure(input: { base: NativeInk; actual: NativeInk; board: Artboard }) {
  const { base, actual, board } = input;
  const next = changes(base, actual, board);
  const rotated = !close(base.angle, actual.angle);
  const resized = !close(base.width, actual.width) || !close(base.height, actual.height);
  return { next, rotated, resized };
}

/** Translate a finished native edit. Vendor elements and native history never enter the document. */
export function sketchIntent(input: { base: readonly ExcalidrawElement[]; actual: readonly ExcalidrawElement[]; board: Artboard; newId(): string }): CanvasIntent | undefined {
  const old = new Map(input.base.filter(isInk).map(el => [el.id, el]));
  const current = input.actual.filter(isInk);
  const strokes = newStrokes({ ...input, current, old });
  const changed = current.flatMap(actual => {
    const base = old.get(actual.id);
    if (!base) return [];
    old.delete(actual.id);
    return [measure({ base, actual, board: input.board })];
  });
  if (strokes.length || old.size) return { kind: 'ink', strokes, remove: [...old.keys()] };
  return poseIntent(changed);
}

function newStrokes(input: { current: NativeInk[]; old: Map<string, NativeInk>; board: Artboard; newId(): string }) {
  return input.current.filter(el => !input.old.has(el.id) && inside(el, input.board))
    .map(el => convert({ ...el, id: input.newId() }, input.board)).filter((ink): ink is CanvasInk => !!ink);
}

function poseIntent(changed: ReturnType<typeof measure>[]): CanvasIntent | undefined {
  const poses = changed.map(item => item.next).filter((pose): pose is CanvasPose => !!pose);
  if (!poses.length) return undefined;
  const kind = changed.some(item => item.rotated) ? 'rotate' : changed.some(item => item.resized) ? 'resize' : 'move';
  return { kind, poses };
}
