import { canvasInk, pose, type Artboard, type CanvasInk, type CanvasPose } from '@sanaa/contracts';
import { fitTogether, storedCenter, type CanvasIntent, type CanvasLayerView } from '@sanaa/canvas/engine';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { NativeInk } from './projection.js';

const round = (value: number) => Number(value.toFixed(5));
const close = (a: number, b: number) => Math.abs(a - b) < 0.00001;
const limit = (value: number) => Math.max(0, Math.min(1, value));

function rectangle(ink: NativeInk, board: Artboard) {
  const xs = ink.points.map(point => point[0]), ys = ink.points.map(point => point[1]);
  const x = Math.min(0, ...xs), y = Math.min(0, ...ys);
  const width = Math.max(4, Math.max(0, ...xs) - x), height = Math.max(4, Math.max(0, ...ys) - y);
  return { x, y, width, height, bounds: { x: (ink.x + x) / board.width, y: (ink.y + y) / board.height,
    width: limit(width / board.width), height: limit(height / board.height) } };
}

const degrees = (angle: number) => ((angle % 360) + 540) % 360 - 180;

function convert(ink: NativeInk, board: Artboard) {
  const box = rectangle(ink, board);
  const stride = Math.max(1, Math.ceil((ink.points.length - 1) / 600));
  const points = ink.points.filter((_, index) => index % stride === 0 || index === ink.points.length - 1).map(([x, y]) => [
    round(limit((x - box.x) / box.width)), round(limit((y - box.y) / box.height)),
  ]);
  const [bounds] = fitTogether(board, [{ bounds: box.bounds, turn: 0 }]);
  return canvasInk.safeParse({ id: ink.id, bounds, points, rotation: degrees(ink.angle * 180 / Math.PI) }).data;
}

/** Excalidraw places ink in the world. The document stores it as if its groups were not rotated. */
function changes(before: NativeInk, after: NativeInk, options: { board: Artboard; view?: CanvasLayerView }) {
  const { x, y, width, height, angle } = before;
  if ([x - after.x, y - after.y, width - after.width, height - after.height, angle - after.angle].every(value => close(value, 0))) return undefined;
  const { board, view } = options;
  const box = rectangle(after, board), turn = view?.ancestorRotation ?? 0;
  const world = { x: after.x + box.x + box.width / 2, y: after.y + box.y + box.height / 2 };
  const stored = view ? storedCenter(board, { view, world }) : world;
  return { id: after.id, turn, rotation: degrees(after.angle * 180 / Math.PI - turn), bounds: { ...box.bounds,
    x: box.bounds.x + (stored.x - world.x) / board.width, y: box.bounds.y + (stored.y - world.y) / board.height } };
}

function inside(ink: NativeInk, board: Artboard) {
  return ink.points.some(([x, y]) => ink.x + x >= 0 && ink.x + x <= board.width && ink.y + y >= 0 && ink.y + y <= board.height);
}

function isInk(el: ExcalidrawElement): el is NativeInk {
  return el.type === 'freedraw' && !el.isDeleted;
}

function measure(input: { base: NativeInk; actual: NativeInk; board: Artboard; view?: CanvasLayerView }) {
  const { base, actual, board, view } = input;
  const next = changes(base, actual, { board, view });
  const rotated = !close(base.angle, actual.angle);
  const resized = !close(base.width, actual.width) || !close(base.height, actual.height);
  return { next, rotated, resized };
}

type SketchEdit = { base: readonly ExcalidrawElement[]; actual: readonly ExcalidrawElement[]; board: Artboard; layers: readonly CanvasLayerView[]; newId(native: string): string };

/** Translate a finished native edit. Vendor elements and native history never enter the document. */
export function sketchIntent(input: SketchEdit): CanvasIntent | undefined {
  const old = new Map(input.base.filter(isInk).map(el => [el.id, el]));
  const current = input.actual.filter(isInk);
  const strokes = newStrokes({ ...input, current, old });
  const changed = current.flatMap(actual => {
    const base = old.get(actual.id);
    if (!base) return [];
    old.delete(actual.id);
    return [measure({ base, actual, board: input.board, view: input.layers.find(view => view.layer.id === actual.id) })];
  });
  if (strokes.length || old.size) return { kind: 'ink', strokes, remove: [...old.keys()] };
  return poseIntent(changed, input.board);
}

function newStrokes(input: { current: NativeInk[]; old: Map<string, NativeInk>; board: Artboard; newId(native: string): string }) {
  return input.current.filter(el => !input.old.has(el.id) && inside(el, input.board))
    .map(el => convert({ ...el, id: input.newId(el.id) }, input.board)).filter((ink): ink is CanvasInk => !!ink);
}

function poseIntent(changed: ReturnType<typeof measure>[], board: Artboard): CanvasIntent | undefined {
  const moved = changed.flatMap(({ next }) => next ? [next] : []);
  const boxes = fitTogether(board, moved);
  const poses = moved.map(({ id, rotation }, index) => pose.safeParse({ id, rotation, bounds: boxes[index] }).data)
    .filter((pose): pose is CanvasPose => !!pose);
  if (!poses.length) return undefined;
  const kind = changed.some(item => item.rotated) ? 'rotate' : changed.some(item => item.resized) ? 'resize' : 'move';
  return { kind, poses };
}
