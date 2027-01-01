import { SaxesParser } from 'saxes';
import { color, pathViewBox, svgImportLimit } from '@sanaa/contracts';

import { identity, invalidSvg, multiply, numbers, readTransform, scalar, type Matrix } from './svg-transform.js';

export type Paint = { fill: string | null; stroke?: string; strokeWidth?: number };
const allowed = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'text']);
const fail = invalidSvg;
type Attributes = Record<string, string>;
type ParsedNode = {
  tag: string; a: Attributes; paint: Paint; matrix: Matrix; opacity: number;
  children: ParsedNode[]; text: string; complexText: boolean;
};
const paintColor = (value: string) => {
  if (value === 'none') return null;
  const named: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', gray: '#808080', grey: '#808080' };
  value = named[value.toLowerCase()] ?? value;
  const expanded = value.replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3');
  const parsed = color.safeParse(expanded);
  if (!parsed.success) throw fail();
  return parsed.data;
};

function readPaint(a: Record<string, string>, inherited: Paint): Paint {
  const fill = a.fill === undefined ? inherited.fill : paintColor(a.fill);
  const stroke = a.stroke === undefined ? inherited.stroke : paintColor(a.stroke) ?? undefined;
  const strokeWidth = scalar(a['stroke-width'], inherited.strokeWidth ?? 1);
  if (strokeWidth < 0) throw fail();
  return { fill, stroke: strokeWidth === 0 ? undefined : stroke, strokeWidth };
}
export function rectangle({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return `M${x} ${y}h${w}v${h}h${-w}Z`;
}
export function ellipse({ x, y, rx, ry }: { x: number; y: number; rx: number; ry: number }) {
  return `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
}

export function shape(tag: string, a: Record<string, string>) {
  const n = (key: string, fallback?: number) => scalar(a[key], fallback);
  switch (tag) {
    case 'path': return a.d ?? '';
    case 'rect': return roundedRect(a);
    case 'circle': return readEllipse(a, 'r', 'r');
    case 'ellipse': return readEllipse(a, 'rx', 'ry');
    case 'line': return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    default: return pointPath(a.points, tag === 'polygon');
  }
}

function readEllipse(a: Attributes, rxKey: string, ryKey: string) {
  const rx = scalar(a[rxKey]), ry = scalar(a[ryKey]);
  if (Math.min(rx, ry) <= 0) throw fail();
  return ellipse({ x: scalar(a.cx), y: scalar(a.cy), rx, ry });
}

function pointPath(raw: string | undefined, closed: boolean) {
  const values = numbers(raw ?? '');
  if (values.length < 4 || values.length % 2 !== 0) throw fail();
  return 'M' + values.join(' ') + (closed ? 'Z' : '');
}

function roundedRect(a: Attributes) {
  const x = scalar(a.x), y = scalar(a.y), w = scalar(a.width), h = scalar(a.height);
  if (w <= 0 || h <= 0) throw fail();
  const rx = Math.min(w / 2, scalar(a.rx ?? a.ry));
  const ry = Math.min(h / 2, scalar(a.ry ?? a.rx));
  if (rx < 0 || ry < 0) throw fail();
  if (rx === 0 || ry === 0) return rectangle({ x, y, w, h });
  const arc = `a${rx} ${ry} 0 0 1`;
  return `M${x+rx} ${y}h${w-2*rx}${arc} ${rx} ${ry}v${h-2*ry}${arc} ${-rx} ${ry}h${2*rx-w}${arc} ${-rx} ${-ry}v${2*ry-h}${arc} ${rx} ${-ry}Z`;
}

function viewBox(a: Attributes) {
  const values = a.viewBox === undefined ? [0, 0, scalar(a.width), scalar(a.height)] : numbers(a.viewBox);
  if (values.length !== 4) throw fail();
  const [x, y, width, height] = values;
  const parsed = pathViewBox.safeParse({ x, y, width, height });
  if (!parsed.success) throw fail();
  return parsed.data;
}

const styleKeys = new Set(['fill', 'stroke', 'stroke-width', 'opacity', 'font-size']);
function attributes(raw: Attributes) {
  const result = { ...raw };
  for (const entry of (raw.style ?? '').split(';')) {
    const colon = entry.indexOf(':');
    const key = entry.slice(0, colon).trim().toLowerCase();
    if (colon >= 0 && styleKeys.has(key)) result[key] = entry.slice(colon + 1).trim();
  }
  return result;
}

function node(tag: string, a: Attributes, parent?: ParsedNode): ParsedNode {
  const opacity = a.opacity?.endsWith('%') ? scalar(a.opacity.slice(0, -1)) / 100 : scalar(a.opacity, 1);
  return { tag, a, paint: readPaint(a, parent?.paint ?? { fill: '#000000' }),
    matrix: multiply(parent?.matrix ?? identity, readTransform(a.transform)),
    opacity: Math.max(0, Math.min(1, opacity)), children: [], text: '', complexText: false };
}

function reportAttributes(tag: string, a: Attributes, skipped: string[]) {
  for (const key of Object.keys(a)) {
    if (/^on/i.test(key) || /(^|:)href$/i.test(key)) skipped.push(tag + '@' + key);
  }
}

function stripPaintReferences(tag: string, a: Attributes, skipped: string[]) {
  for (const key of ['fill', 'stroke']) {
    if (/url\s*\(/i.test(a[key] ?? '')) {
      a[key] = 'none';
      skipped.push(tag + '@' + key);
    }
  }
}

type ImportState = { stack: (ParsedNode | null)[]; skipped: string[]; root?: ParsedNode; count: number };

function supported(name: string, parent: ParsedNode | null | undefined) {
  if (parent === undefined) return name === 'svg';
  return (parent?.tag === 'g' || parent?.tag === 'svg') && allowed.has(name);
}

function open(state: ImportState, tag: { name: string; attributes: Attributes }) {
  const { stack, skipped } = state;
  const parent = stack.at(-1);
  const { name, attributes: raw } = tag;
  if (++state.count > 5000 || stack.length > 249) throw fail();
  reportAttributes(name, raw, skipped);
  if (stack.length === 0 && name !== 'svg') throw fail();
  if (parent?.tag === 'text') parent.complexText = true;
  if (!supported(name, parent)) {
    skipped.push(name);
    stack.push(null);
    return;
  }
  const a = attributes(raw);
  stripPaintReferences(name, a, skipped);
  const next = node(name, a, parent ?? undefined);
  if (parent) parent.children.push(next);
  else state.root = next;
  stack.push(next);
}

export type { ParsedNode };

export function parseSvg(svg: string) {
  if (Buffer.byteLength(svg) > svgImportLimit) throw fail();
  const parser = new SaxesParser();
  const state: ImportState = { stack: [], skipped: [], count: 0 };
  parser.on('error', () => { throw fail(); });
  parser.on('doctype', () => { throw fail(); });
  parser.on('opentag', tag => open(state, tag));
  parser.on('closetag', () => { state.stack.pop(); });
  const appendText = (text: string) => {
    const current = state.stack.at(-1);
    if (current?.tag === 'text') current.text += text;
  };
  parser.on('text', appendText);
  parser.on('cdata', appendText);
  parser.write(svg).close();
  if (!state.root) throw fail();
  return { root: state.root, box: viewBox(state.root.a), skipped: state.skipped };
}
