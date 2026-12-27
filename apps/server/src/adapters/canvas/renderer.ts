import sharp from 'sharp';
import { craftRasterLimits, fontOutlineLimit, rasterMime, Refusal, type Artboard, type FileRef } from '@sanaa/contracts';
import type { CanvasRenderer } from '@sanaa/canvas';
import { renderSvg, type OutlineLine, type ResolveText } from '@sanaa/canvas/engine';

/** The SVG is one string, and V8 holds none over 2^29 characters; this leaves room for the rest of it. */
const embeddedLimit = 400_000_000;

/** Draws artboards. Keeping what it hands back, as a file or a Library asset, is the caller's job. */
export function createSharpRenderer(required: {
  file(id: string): Promise<FileRef>; outline: ResolveText; line: OutlineLine;
  /** The most outlined text, in characters of path data, one export may hold. */
  textBudget?: number;
}) {
  const svg = (board: Artboard) => renderSvg({ board, image: imageResolver(required.file, Math.max(2048, board.width, board.height)), ...textResolvers(required) });
  // Studio writes this SVG itself. `unlimited` lifts libxml's 10 MB per attribute, which one embedded picture passes.
  const png = async (board: Artboard) => sharp(Buffer.from(await svg(board)), { unlimited: true, limitInputPixels: craftRasterLimits.pixels }).png();
  return {
    svg,
    png: async (board: Artboard) => (await png(board)).toBuffer(),
    async previewPng({ artboard, maxSize }: Parameters<CanvasRenderer['previewPng']>[0]) {
      const bytes = await (await png(artboard))
        .resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true }).toBuffer();
      return bytes.toString('base64');
    },
  };
}

/** `side` is the longest a picture is kept at: no artboard shows more of it than its own longest side. */
function imageResolver(file: (id: string) => Promise<FileRef>, side: number) {
  let used = 0;
  const cache = new Map<string, string>();
  const account = (result: string) => {
    used += result.length;
    if (used > embeddedLimit) throw new Refusal('busy', 'The artboard contains too much embedded image data.');
    return result;
  };
  return async (id: string) => {
    const prior = cache.get(id);
    if (prior) return account(prior);
    const source = await file(id);
    if (!rasterMime.safeParse(source.mime).success) throw new Refusal('invalid_input', 'Image layers must refer to an image asset.');
    const image = await sharp(source.path, { limitInputPixels: craftRasterLimits.pixels })
      .autoOrient().resize(side, side, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    const result = account('data:image/png;base64,' + image.toString('base64'));
    cache.set(id, result);
    return result;
  };
}

/**
 * Bounds the outlined text in the SVG of one export. Only text in a chosen typeface can be refused, as it cannot be
 * drawn any other way. A line in the default typeface that no longer fits stays as text, and default lines never count
 * against the chosen typefaces.
 */
function textResolvers({ outline, line, textBudget = 2 * fontOutlineLimit }: { outline: ResolveText; line: OutlineLine; textBudget?: number }) {
  let chosen = 0;
  let fallback = 0;
  return {
    text: async (input: Parameters<ResolveText>[0]) => {
      const result = await outline(input);
      chosen += (typeof result === 'string' ? result : result?.path)?.length ?? 0;
      // Bound the size of the accumulated SVG before rasterizing or saving it.
      if (chosen > textBudget) throw new Refusal('busy', 'The artboard contains too much outlined text. Split it into smaller artboards.');
      return result;
    },
    line: async (content: string) => {
      const result = await line(content);
      if (result === null || chosen + fallback + result.length > textBudget) return null;
      fallback += result.length;
      return result;
    },
  };
}
