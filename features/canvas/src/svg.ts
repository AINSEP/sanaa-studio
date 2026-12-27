import { defaultTextFamilies, Refusal, textLayout, textLineHeight, wrapText, type Artboard, type Layer, type TextOutline } from '@sanaa/contracts';
import { maxLayerDepth } from './geometry.js';

function escaped(text: string) {
  return text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
}
const dimensions = (board: Artboard, layer: Layer) => ({
  x: layer.bounds.x * board.width, y: layer.bounds.y * board.height,
  width: layer.bounds.width * board.width, height: layer.bounds.height * board.height,
});
type ResolveImage = (id: string) => Promise<string>;
export type ResolveText = (input: { id: string; text: string; width?: number }) => Promise<TextOutline | null>;
/** Path data, in ems, for one line in the default typeface; null when the line has to stay as text. */
export type OutlineLine = (line: string) => Promise<string | null>;
type Paint = { board: Artboard; image: ResolveImage; text?: ResolveText; line?: OutlineLine };

async function element(input: Paint & { layer: Layer; depth: number }): Promise<string> {
  const { layer, board, depth } = input;
  if (depth > maxLayerDepth) throw new Refusal('invalid_input', 'This canvas has too many nested groups to export.');
  const { x, y, width, height } = dimensions(board, layer);
  const body = await draw({ ...input, x, y, width, height });
  return `<g ${layer.opacity === undefined ? '' : `opacity="${layer.opacity}" `}transform="rotate(${layer.rotation} ${x + width / 2} ${y + height / 2})">${body}</g>`;
}

async function draw(input: Paint & { layer: Layer; depth: number; x: number; y: number; width: number; height: number }) {
  const { layer, board, image, text, line, depth, x, y, width, height } = input;
  const attrs = `x="${x}" y="${y}" width="${width}" height="${height}"`;
  switch (layer.content.kind) {
    case 'image': return `<image ${attrs} href="${await image(layer.content.assetId)}" preserveAspectRatio="none"/>`;
    case 'text': return drawLayerText(layer.content, { x, y, width, height, text, line });
    case 'shape': return layer.content.shape === 'rectangle' ? `<rect ${attrs} fill="${layer.content.color}"/>`
      : `<ellipse cx="${x + width / 2}" cy="${y + height / 2}" rx="${width / 2}" ry="${height / 2}" fill="${layer.content.color}"/>`;
    case 'path': return drawPath(layer.content, attrs);
    case 'group': return elements({ board, image, text, line, parentId: layer.id, depth: depth + 1 });
  }
}

async function elements(input: Paint & { parentId: string | null; depth: number }) {
  const parts: string[] = [];
  // Serial decoding gives the renderer a predictable memory ceiling for image-heavy artwork.
  for (const layer of input.board.layers.filter(layer => layer.parentId === input.parentId && !layer.hidden)) parts.push(await element({ ...input, layer }));
  return parts.join('');
}

export async function renderSvg(input: Paint) {
  const { width, height } = input.board;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" overflow="hidden">${await elements({ ...input, parentId: null, depth: 0 })}</svg>`;
}

function drawPath(path: Extract<Layer['content'], { kind: 'path' }>, attrs: string) {
  const { x, y, width, height } = path.viewBox;
  const stroke = path.stroke ? `stroke="${path.stroke}" stroke-width="${path.strokeWidth ?? 1}" stroke-linecap="round" stroke-linejoin="round"` : '';
  return `<svg ${attrs} viewBox="${x} ${y} ${width} ${height}" preserveAspectRatio="none" overflow="visible"><path d="${escaped(path.d)}" fill="${path.fill ?? 'none'}" ${stroke}/></svg>`;
}

/** Paint non-ink artwork for the sketch adapter without storing any vendor scene data. */
export async function renderLayerSvg(input: Paint & { layer: Layer; css?: string; bleed?: { x: number; y: number } }) {
  const box = dimensions(input.board, input.layer);
  const body = await draw({ ...input, ...box, depth: 0 });
  // A picture of an SVG cannot reach the page's typefaces, so the caller hands in the ones it needs.
  const style = input.css ? `<style>${escaped(input.css)}</style>` : '';
  // `bleed` widens the picture on every side, for paint that reaches past the layer's box.
  const { x, y } = input.bleed ?? { x: 0, y: 0 };
  const width = box.width + 2 * x, height = box.height + 2 * y;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box.x - x} ${box.y - y} ${width} ${height}">${style}${body}</svg>`;
}

// XML 1.0 Char excludes forbidden controls, lone surrogates and U+FFFE/U+FFFF.
const invalidXmlText = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

type TextBox = { x: number; y: number; width: number; height: number; text?: ResolveText; line?: OutlineLine };

async function drawLayerText(content: Extract<Layer['content'], { kind: 'text' }>, box: TextBox) {
  if (invalidXmlText.test(content.text)) {
    throw new Refusal('invalid_input', 'Canvas text contains a character that SVG cannot represent. Remove it and try again.');
  }
  const { size, width } = textLayout(box, content.fontSize);
  const x = box.x, y = box.y + size;
  const outline = content.fontId && box.text ? await box.text({ id: content.fontId, text: content.text, width }) : null;
  const pen = { x, y, size, color: content.color };
  if (typeof outline === 'string') return outlinePath(outline, pen);
  // A chosen typeface hands back its path, and the lines it could not draw.
  const lines = outline?.lines ?? wrapText(content.text, width).map((text, row) => ({ row, text }));
  const parts = outline?.path ? [outlinePath(outline.path, pen)] : [];
  for (const { row, text } of lines) parts.push(await drawLine(text, { ...pen, y: y + size * textLineHeight * row }, box.line));
  return parts.join('');
}

type Pen = { x: number; y: number; size: number; color: string };

function outlinePath(outline: string, { x, y, size, color }: Pen) {
  return `<path d="${escaped(outline)}" transform="translate(${x} ${y}) scale(${size})" fill="${color}"/>`;
}

async function drawLine(line: string, at: Pen, resolve?: OutlineLine) {
  const outline = await resolve?.(line) ?? null;
  if (outline !== null) return outlinePath(outline, at);
  const style = `xml:space="preserve" font-family="${defaultTextFamilies}" font-size="${at.size}" fill="${at.color}"`;
  return `<text x="${at.x}" y="${at.y}" ${style}>${escaped(line)}</text>`;
}
