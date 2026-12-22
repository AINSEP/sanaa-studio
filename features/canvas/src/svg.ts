import { Refusal, textLineHeight, wrapText, type Artboard, type Layer } from '@sanaa/contracts';
import { maxLayerDepth } from './geometry.js';

function escaped(text: string) {
  return text.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!);
}
const dimensions = (board: Artboard, layer: Layer) => ({
  x: layer.bounds.x * board.width, y: layer.bounds.y * board.height,
  width: layer.bounds.width * board.width, height: layer.bounds.height * board.height,
});
type ResolveImage = (id: string) => Promise<string>;
export type ResolveText = (input: { id: string; text: string }) => Promise<string | null>;
type Paint = { board: Artboard; image: ResolveImage; text?: ResolveText };

async function element(input: Paint & { layer: Layer; depth: number }): Promise<string> {
  const { layer, board, depth } = input;
  if (depth > maxLayerDepth) throw new Refusal('invalid_input', 'This canvas has too many nested groups to export.');
  const { x, y, width, height } = dimensions(board, layer);
  const body = await draw({ ...input, x, y, width, height });
  return `<g ${layer.opacity === undefined ? '' : `opacity="${layer.opacity}" `}transform="rotate(${layer.rotation} ${x + width / 2} ${y + height / 2})">${body}</g>`;
}

async function draw(input: Paint & { layer: Layer; depth: number; x: number; y: number; width: number; height: number }) {
  const { layer, board, image, text, depth, x, y, width, height } = input;
  const attrs = `x="${x}" y="${y}" width="${width}" height="${height}"`;
  switch (layer.content.kind) {
    case 'image': return `<image ${attrs} href="${await image(layer.content.assetId)}" preserveAspectRatio="none"/>`;
    case 'text': return drawLayerText(layer.content, { x, y, width, height, text });
    case 'shape': return layer.content.shape === 'rectangle' ? `<rect ${attrs} fill="${layer.content.color}"/>`
      : `<ellipse cx="${x + width / 2}" cy="${y + height / 2}" rx="${width / 2}" ry="${height / 2}" fill="${layer.content.color}"/>`;
    case 'path': return drawPath(layer.content, attrs);
    case 'group': return elements({ board, image, text, parentId: layer.id, depth: depth + 1 });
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
export async function renderLayerSvg(input: Paint & { layer: Layer }) {
  const box = dimensions(input.board, input.layer);
  const body = await draw({ ...input, ...box, depth: 0 });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="${box.x} ${box.y} ${box.width} ${box.height}">${body}</svg>`;
}

// XML 1.0 Char excludes forbidden controls, lone surrogates and U+FFFE/U+FFFF.
const invalidXmlText = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u;

async function drawLayerText(content: Extract<Layer['content'], { kind: 'text' }>, box: { x: number; y: number; width: number; height: number; text?: ResolveText }) {
  if (invalidXmlText.test(content.text)) {
    throw new Refusal('invalid_input', 'Canvas text contains a character that SVG cannot represent. Remove it and try again.');
  }
  const size = content.fontSize ?? box.height * 0.8;
  const x = box.x, y = box.y + size;
  const outline = content.fontId && box.text ? await box.text({ id: content.fontId, text: content.text }) : null;
  if (outline !== null) return `<path d="${escaped(outline)}" transform="translate(${x} ${y}) scale(${size})" fill="${content.color}"/>`;
  const style = `xml:space="preserve" font-family="sans-serif" font-size="${size}" fill="${content.color}"`;
  return wrapText(content.text, box.width / size).map((line, index) => {
    const baseline = y + size * textLineHeight * index;
    return `<text x="${x}" y="${baseline}" ${style}>${escaped(line)}</text>`;
  }).join('');
}
