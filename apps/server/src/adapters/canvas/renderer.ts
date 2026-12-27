import sharp from 'sharp';
import { craftRasterLimits, fontOutlineLimit, rasterMime, Refusal, type Artboard, type FileRef } from '@sanaa/contracts';
import type { CanvasRenderer } from '@sanaa/canvas';
import { renderSvg, type ResolveText } from '@sanaa/canvas/engine';

/** The SVG is one string, and V8 holds none over 2^29 characters; this leaves room for the rest of it. */
const embeddedLimit = 400_000_000;

/** Draws artboards. Keeping what it hands back, as a file or a Library asset, is the caller's job. */
export function createSharpRenderer(required: { file(id: string): Promise<FileRef>; outline: ResolveText }) {
  const svg = (board: Artboard) => renderSvg({ board, image: imageResolver(required.file, Math.max(2048, board.width, board.height)), text: textResolver(required.outline) });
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

function textResolver(outline: ResolveText): ResolveText {
  let used = 0;
  return async input => {
    const result = await outline(input);
    used += result?.length ?? 0;
    // Bound the size of the accumulated SVG before rasterizing or saving it.
    if (used > 10 * fontOutlineLimit / 2) throw new Refusal('busy', 'The artboard contains too much outlined text. Split it into smaller artboards.');
    return result;
  };
}
