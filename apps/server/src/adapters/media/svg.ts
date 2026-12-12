import { SaxesParser, type SaxesTagNS } from 'saxes';
import type { Probe } from '@sanaa/contracts';

const svgNamespace = 'http://www.w3.org/2000/svg';
const isSvg = (tag: SaxesTagNS) => tag.local === 'svg' && (tag.uri === svgNamespace || tag.uri === '');

export function svgRoot(bytes: Buffer): SaxesTagNS | undefined {
  if (!/^\s*</.test(bytes.toString('utf8', 0, Math.min(bytes.length, 256)))) return;
  const parser = new SaxesParser({ xmlns: true });
  const stop = Symbol();
  let root: SaxesTagNS | undefined;
  parser.on('opentag', tag => { if (isSvg(tag)) root = tag; throw stop; });
  try { parser.write(bytes.toString('utf8')); }
  catch (error) { if (error !== stop) return; }
  return root;
}

export function svgDimensions(root: SaxesTagNS | undefined): Probe {
  if (!root) return {};
  const box = root.attributes.viewBox?.value.trim().split(/[\s,]+/).map(Number);
  return {
    width: pixels(root.attributes.width?.value, box?.[2]),
    height: pixels(root.attributes.height?.value, box?.[3]),
  };
}

function pixels(value: string | undefined, fallback?: number) {
  const match = value?.trim().match(/^(\d+(?:\.\d+)?|\.\d+)(?:px)?$/i);
  const rounded = Math.round(match ? Number(match[1]) : fallback ?? 0);
  return Number.isSafeInteger(rounded) && rounded > 0 ? rounded : undefined;
}

const escapeText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const escapeAttribute = (text: string) => escapeText(text).replaceAll('"', '&quot;')
  .replaceAll('\t', '&#9;').replaceAll('\n', '&#10;').replaceAll('\r', '&#13;');

function safeAttribute({ local, value }: { local: string; value: string }) {
  if (/^on/i.test(local)) return false;
  return local.toLowerCase() !== 'href' || /^(#|data:)/i.test(value.trim());
}

function startTag(tag: SaxesTagNS) {
  const attributes = Object.values(tag.attributes).filter(safeAttribute)
    .map(({ name, value }) => ' ' + name + '="' + escapeAttribute(value) + '"').join('');
  return '<' + tag.name + attributes + '>';
}

/** Parse XML without loading DTDs or external entities, and serialize only passive content. */
export function svgSanitizer(emit: (text: string) => void) {
  const parser = new SaxesParser({ xmlns: true });
  let skipped = 0;
  let seenRoot = false;
  const content = (text: string) => { if (!skipped) emit(escapeText(text)); };
  parser.on('opentag', tag => {
    if (!seenRoot && !isSvg(tag)) throw new Error('Expected an SVG document.');
    seenRoot = true;
    if (skipped || /^(script|metadata)$/i.test(tag.local)) { skipped++; return; }
    emit(startTag(tag));
  });
  parser.on('closetag', tag => {
    if (skipped) { skipped--; return; }
    emit('</' + tag.name + '>');
  });
  parser.on('text', content);
  parser.on('cdata', content);
  return parser;
}
