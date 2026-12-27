import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { craftRasterLimits, Refusal, type FileRef } from '@sanaa/contracts';
import type { LibraryImages } from '@sanaa/media-library';
import { openMediaFile } from './inspect.js';
import { psdPreview } from './psd-preview.js';
import { svgSanitizer } from './svg.js';

/** The passive drawing of an SVG: no scripts, outside links, DTDs or entities reach the rasteriser. */
async function passiveSvg(path: string) {
  const parts: string[] = [];
  const parser = svgSanitizer(part => parts.push(part));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const file = await openMediaFile(path);
  try {
    await pipeline(file.createReadStream({ autoClose: false }), async chunks => {
      for await (const chunk of chunks) parser.write(decoder.decode(chunk, { stream: true }));
      parser.write(decoder.decode()).close();
    });
  } finally { await file.close(); }
  return Buffer.from(parts.join(''));
}

/** Only the first frame of an animation is decoded. */
export function createLibraryImages(): LibraryImages {
  return {
    psdPreview: ({ path }: FileRef) => psdPreview(path),
    async png({ path, mime }: FileRef, maxSize: number) {
      try {
        const source = mime === 'image/svg+xml' ? await passiveSvg(path) : path;
        const bytes = await sharp(source, { limitInputPixels: craftRasterLimits.pixels }).timeout({ seconds: 15 })
          .autoOrient().resize(maxSize, maxSize, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        return bytes.toString('base64');
      } catch (error) {
        if (error instanceof Refusal) throw error;
        throw new Refusal('invalid_input', 'This picture could not be drawn. It may be damaged or have too many pixels.');
      }
    },
  };
}
