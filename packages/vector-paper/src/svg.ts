import { SaxesParser } from 'saxes';
import { Refusal, color, pathViewBox } from '@sanaa/contracts';

export type Paint = { fill: string | null; stroke?: string; strokeWidth?: number };
export type ImportedPath = Paint & { d: string };
const allowed = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line']);
const fail = () => new Refusal('invalid_input', 'Use a simple SVG with paths or basic shapes, solid paint and no transforms, references or scripts.');
const number = (raw: string | undefined, fallback = 0) => {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isFinite(value) || Math.abs(value) > 1_000_000) throw fail();
  return value;
};
const paintColor = (value: string) => {
  if (value === 'none') return null;
  if (value === 'black') return '#000000';
  if (value === 'white') return '#ffffff';
  const expanded = value.replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3');
  const parsed = color.safeParse(expanded);
  if (!parsed.success) throw fail();
  return parsed.data;
};

function readPaint(a: Record<string, string>, inherited: Paint): Paint {
  const fill = a.fill === undefined ? inherited.fill : paintColor(a.fill);
  const stroke = a.stroke === undefined ? inherited.stroke : paintColor(a.stroke) ?? undefined;
  const strokeWidth = number(a['stroke-width'], inherited.strokeWidth ?? 1);
  if (stroke && (strokeWidth <= 0 || strokeWidth > 1000)) throw fail();
  return { fill, stroke, strokeWidth };
}
export function rectangle({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return `M${x} ${y}h${w}v${h}h${-w}Z`;
}
export function ellipse({ x, y, rx, ry }: { x: number; y: number; rx: number; ry: number }) {
  return `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
}

function shape(tag: string, a: Record<string, string>) {
  const n = (key: string, fallback?: number) => number(a[key], fallback);
  switch (tag) {
    case 'path': return a.d ?? '';
    case 'rect': return rectangle({ x: n('x'), y: n('y'), w: n('width'), h: n('height') });
    case 'circle': return ellipse({ x: n('cx'), y: n('cy'), rx: n('r'), ry: n('r') });
    case 'ellipse': return ellipse({ x: n('cx'), y: n('cy'), rx: n('rx'), ry: n('ry') });
    case 'line': return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    default: return 'M' + a.points + (tag === 'polygon' ? 'Z' : '');
  }
}

function viewBox(a: Record<string, string>) {
  const [x, y, width, height] = a.viewBox?.trim().split(/[\s,]+/).map(value => number(value))
    ?? [0, 0, number(a.width?.replace(/px$/, '')), number(a.height?.replace(/px$/, ''))];
  const parsed = pathViewBox.safeParse({ x, y, width, height });
  if (!parsed.success) throw fail();
  return parsed.data;
}

type Tag = { name: string; attributes: Record<string, string> };
const common = ['id', 'fill', 'stroke', 'stroke-width'];
const tagAttrs: Record<string, string[]> = {
  svg: ['xmlns', 'version', 'viewBox', 'width', 'height'], g: [], path: ['d'],
  rect: ['x', 'y', 'width', 'height'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'],
  polygon: ['points'], polyline: ['points'], line: ['x1', 'y1', 'x2', 'y2'],
};
function checkTag(tag: Tag, depth: number) {
  const { name, attributes } = tag;
  if (!allowed.has(name) || (name === 'svg') !== (depth === 0) || depth > 24) throw fail();
  const attrs = new Set([...common, ...tagAttrs[name]!]);
  if (Object.keys(attributes).some(key => !attrs.has(key))) throw fail();
  const dimensions = ['width', 'height', 'r', 'rx', 'ry'];
  if (name !== 'svg' && dimensions.some(key => attributes[key] !== undefined && number(attributes[key]) <= 0)) throw fail();
}

export function parseSvg(svg: string) {
  const parser = new SaxesParser();
  const paths: ImportedPath[] = [];
  const stack: Paint[] = [];
  let box: ReturnType<typeof viewBox> | undefined;
  parser.on('error', () => { throw fail(); });
  parser.on('doctype', () => { throw fail(); });
  parser.on('opentag', tag => {
    checkTag(tag, stack.length);
    const a = tag.attributes;
    const paint = readPaint(a, stack.at(-1) ?? { fill: '#000000' });
    stack.push(paint);
    if (tag.name === 'svg') box = viewBox(a);
    if (tag.name === 'svg' || tag.name === 'g') return;
    const d = shape(tag.name, a);
    if (!d || d.length > 32_768 || paths.length >= 100) throw fail();
    if (paint.fill || paint.stroke) paths.push({ ...paint, d });
  });
  parser.on('closetag', () => { stack.pop(); });
  parser.write(svg).close();
  if (!box || paths.length === 0) throw fail();
  return { box, paths };
}
