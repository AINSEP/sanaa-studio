import { canvasTextLimit, pathDataLimit, bounds, type Artboard, type Bounds, type Layer } from '@sanaa/contracts';
import { parseSvg, shape, type ParsedNode } from './svg.js';
import { invalidSvg, multiply, scalar, type Matrix } from './svg-transform.js';

// The shape of the canvas port's importSvg. Only index.ts may import @sanaa/canvas, and it checks this against the port.
type Input = { svg: string; artboard: Pick<Artboard, 'width' | 'height'> };
type Entry = Pick<Layer, 'bounds' | 'content' | 'rotation' | 'opacity'> & { parent: number | null };
type Result = { layers: readonly Entry[]; skipped: readonly string[] };
type Convert = (input: { d: string; matrix: Matrix; paint: ParsedNode['paint'] }) => Pick<Entry, 'bounds' | 'content'>;
type Context = { artboard: Input['artboard']; viewport: Matrix; skipped: string[]; layers: Entry[]; path: Convert };

export function svgLayers(input: Input, path: Convert): Result {
  const { artboard } = input;
  const { root, box, skipped } = parseSvg(input.svg);
  // Leave a small margin for strokes at the SVG viewport edge.
  const scale = 0.9 * Math.min(artboard.width / box.width, artboard.height / box.height);
  const dx = (artboard.width - box.width * scale) / 2 - box.x * scale;
  const dy = (artboard.height - box.height * scale) / 2 - box.y * scale;
  const context: Context = { artboard, viewport: [scale, 0, 0, scale, dx, dy], skipped, layers: [], path };
  for (const child of root.children) visit(child, context, { parent: null, opacity: root.opacity });
  if (context.layers.length === 0 && skipped.length === 0) throw invalidSvg();
  return { layers: context.layers, skipped };
}

type Placement = { parent: number | null; opacity: number };

function visit(node: ParsedNode, context: Context, placement: Placement): Bounds | undefined {
  const opacity = node.opacity * placement.opacity;
  const flags = { parent: placement.parent, opacity: opacity === 1 ? undefined : opacity };
  if (node.tag === 'g') return group(node, context, flags);
  const matrix = multiply(context.viewport, node.matrix);
  const entry = node.tag === 'text' ? textLayer(node, matrix, context.artboard) : pathLayer(node, matrix, context.path);
  if (!entry) { context.skipped.push(node.tag); return; }
  context.layers.push({ ...entry, ...flags });
  return entry.bounds;
}

function group(node: ParsedNode, context: Context, flags: Pick<Entry, 'parent' | 'opacity'>) {
  const index = context.layers.length;
  const entry: Entry = { ...flags, bounds: { x: 0, y: 0, width: 1, height: 1 }, rotation: 0, content: { kind: 'group' } };
  context.layers.push(entry);
  const children = node.children.flatMap(child => {
    const box = visit(child, context, { parent: index, opacity: 1 });
    return box ? [box] : [];
  });
  if (children.length) entry.bounds = union(children);
  return entry.bounds;
}

function union(boxes: Bounds[]) {
  const x = Math.min(...boxes.map(box => box.x));
  const y = Math.min(...boxes.map(box => box.y));
  const right = Math.max(...boxes.map(box => box.x + box.width));
  const bottom = Math.max(...boxes.map(box => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

function pathLayer(node: ParsedNode, matrix: Matrix, convert: Convert) {
  const { paint, tag, a } = node;
  if (!paint.fill && !paint.stroke) return;
  const d = shape(tag, a);
  if (!d || d.length > pathDataLimit) throw invalidSvg();
  const strokeWidth = scaledStroke(paint, matrix);
  return { ...convert({ d, matrix, paint: { ...paint, strokeWidth } }), rotation: 0 };
}

function scaledStroke(paint: ParsedNode['paint'], [a, b, c, d]: Matrix) {
  // A path layer has one stroke width, so use the geometric mean under a nonuniform transform.
  return paint.stroke ? (paint.strokeWidth ?? 1) * Math.sqrt(Math.abs(a*d-b*c)) : undefined;
}

type TextBox = { text: string; size: number; x: number; y: number };
function textBox(node: ParsedNode): TextBox | undefined {
  const { a } = node;
  const text = node.text.trim().replace(/\s+/g, ' ');
  if (node.complexText || !text || text.length > canvasTextLimit || !node.paint.fill || node.paint.stroke) return;
  return { text, size: scalar(a['font-size'], 16), x: scalar(a.x), y: scalar(a.y) };
}

function textLayer(node: ParsedNode, matrix: Matrix, board: Input['artboard']) {
  const layout = textBox(node);
  if (!layout) return;
  const [a, b, c, d, e, f] = matrix;
  const scale = Math.hypot(a, b);
  // Studio text supports rotation and uniform scale. Skewed and reflected text needs outlining.
  if (Math.abs(a-d) > 1e-7 || Math.abs(b+c) > 1e-7 || scale === 0 || layout.size <= 0) return;
  const { text, size, x, y } = layout;
  const width = size * text.length * 0.65 * scale;
  const height = size * 1.25 * scale;
  const cx = x + width / (2 * scale), cy = y - size + height / (2 * scale);
  const box = bounds.safeParse({ x: (a*cx+c*cy+e-width/2)/board.width, y: (b*cx+d*cy+f-height/2)/board.height,
    width: width/board.width, height: height/board.height });
  if (!box.success) return;
  return { bounds: box.data, rotation: Math.atan2(b, a) * 180 / Math.PI,
    content: { kind: 'text' as const, text, color: node.paint.fill! } };
}
