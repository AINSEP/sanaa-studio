import { bounds, vectorPath, type Artboard, type Bounds, type VectorPath } from '@sanaa/contracts';
import type { CanvasPoint } from './ports.js';

export type PenAnchor = { point: CanvasPoint; incoming?: CanvasPoint; outgoing?: CanvasPoint };
export type PenPath = { bounds: Bounds; content: VectorPath };
export const maxPenAnchors = 2560;
export const penStroke = '#28252b';

const pair = ({ x, y }: CanvasPoint) => `${Number(x.toFixed(3))} ${Number(y.toFixed(3))}`;

function segment(from: PenAnchor, to: PenAnchor) {
  if (!from.outgoing && !to.incoming) return 'L' + pair(to.point);
  return 'C' + [from.outgoing ?? from.point, to.incoming ?? to.point, to.point].map(pair).join(' ');
}

export function penPathData(anchors: readonly PenAnchor[], closed: boolean) {
  const first = anchors[0];
  if (!first) return '';
  const segments = anchors.slice(1).map((anchor, index) => segment(anchors[index]!, anchor));
  if (closed) segments.push(segment(anchors[anchors.length - 1]!, first), 'Z');
  return 'M' + pair(first.point) + segments.join('');
}

type Size = Pick<Artboard, 'width' | 'height'>;
function penBox(points: CanvasPoint[], board: Size) {
  const xs = points.map(point => point.x), ys = points.map(point => point.y);
  const x = Math.max(0, Math.min(...xs) - 1), y = Math.max(0, Math.min(...ys) - 1);
  const right = Math.min(board.width, Math.max(...xs) + 1), bottom = Math.min(board.height, Math.max(...ys) + 1);
  return { x, y, width: right - x, height: bottom - y };
}

function controls(anchors: readonly PenAnchor[], closed: boolean) {
  return anchors.flatMap(({ point, incoming, outgoing }, index) => [
    point, (closed || index > 0) ? incoming : undefined,
    (closed || index < anchors.length - 1) ? outgoing : undefined,
  ].filter(value => value !== undefined));
}

export function buildPenPath(anchors: readonly PenAnchor[], options: Size & { closed: boolean }): PenPath | undefined {
  if (anchors.length < 2 || anchors.length > maxPenAnchors) return;
  const points = controls(anchors, options.closed);
  if (new Set(points.map(pair)).size < 2) return;
  const viewBox = penBox(points, options);
  const box = bounds.safeParse({ x: viewBox.x / options.width, y: viewBox.y / options.height,
    width: viewBox.width / options.width, height: viewBox.height / options.height });
  const content = vectorPath.safeParse({ kind: 'path', d: penPathData(anchors, options.closed), viewBox,
    fill: null, stroke: penStroke, strokeWidth: 2 });
  if (box.success && content.success) return { bounds: box.data, content: content.data };
}

export function dragPenHandle(anchor: PenAnchor, input: { side: 'incoming' | 'outgoing'; point: CanvasPoint; independent: boolean }): PenAnchor {
  const { side, point, independent } = input;
  const next = { ...anchor, [side]: point };
  if (independent) return next;
  const opposite = side === 'incoming' ? 'outgoing' : 'incoming';
  return { ...next, [opposite]: { x: 2 * anchor.point.x - point.x, y: 2 * anchor.point.y - point.y } };
}
