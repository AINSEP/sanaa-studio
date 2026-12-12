import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { openMediaFile } from '../media/inspect.js';
import { svgSanitizer } from '../media/svg.js';
import type { MetadataCleaner } from '../craft/metadata.js';

export const cleanSvg: MetadataCleaner = async ({ source, output }) => {
  const file = await openMediaFile(source);
  try {
    await pipeline(file.createReadStream({ autoClose: false }), async function* (chunks) {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let parts: string[] = [];
      const parser = svgSanitizer(part => parts.push(part));
      for await (const chunk of chunks) {
        parser.write(decoder.decode(chunk, { stream: true }));
        yield parts.join('');
        parts = [];
      }
      parser.write(decoder.decode()).close();
      yield parts.join('');
    }, createWriteStream(output, { flags: 'wx', mode: 0o600 }));
    return output;
  } finally { await file.close(); }
};
