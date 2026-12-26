import sharp from 'sharp';
import { rasterMime, Refusal, type Artboard, type FileRef } from '@sanaa/contracts';
import type { CanvasRenderer } from '@sanaa/canvas';
import { renderSvg, type OutlineLine, type ResolveText } from '@sanaa/canvas/engine';

/** Draws artboards. Keeping what it hands back, as a file or a Library asset, is the caller's job. */
export function createSharpRenderer(required: { file(id: string): Promise<FileRef>; outline: ResolveText; line: OutlineLine }) {
  const svg = (board: Artboard) => renderSvg({ board, image: imageResolver(required.file), ...textResolvers(required) });
  const png = async (board: Artboard) => sharp(Buffer.from(await svg(board))).png();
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

function imageResolver(file: (id: string) => Promise<FileRef>) {
  let used = 0;
  const cache = new Map<string, string>();
  const account = (result: string) => {
    used += result.length;
    if (used > 32 * 1024 * 1024) throw new Refusal('busy', 'The artboard contains too much embedded image data.');
    return result;
  };
  return async (id: string) => {
    const prior = cache.get(id);
    if (prior) return account(prior);
    const source = await file(id);
    if (!rasterMime.safeParse(source.mime).success) throw new Refusal('invalid_input', 'Image layers must refer to an image asset.');
    const image = await sharp(source.path, { limitInputPixels: 32_000_000 })
      .autoOrient().resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    const result = account('data:image/png;base64,' + image.toString('base64'));
    cache.set(id, result);
    return result;
  };
}

/** Chosen and default typefaces share one budget for the SVG of one export. */
function textResolvers(required: { outline: ResolveText; line: OutlineLine }) {
  let used = 0;
  const spend = (result: string | null) => {
    used += result?.length ?? 0;
    // Bound the size of the accumulated SVG before rasterizing or saving it.
    if (used > 12 * 1024 * 1024) throw new Refusal('busy', 'The artboard contains too much outlined text. Split it into smaller artboards.');
    return result;
  };
  return {
    text: async (input: Parameters<ResolveText>[0]) => spend(await required.outline(input)),
    line: async (line: string) => spend(await required.line(line)),
  };
}
