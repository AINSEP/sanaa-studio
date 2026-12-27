import { open } from 'node:fs/promises';
import type { MetadataCleaner } from '../craft/metadata.js';
import { readAt, writePieces } from './pieces.js';

/** Image resources that say who, when, where or with what: captions, IPTC, URLs, EXIF, XMP and the caption digest. */
const personal = new Set([1008, 1020, 1028, 1035, 1054, 1058, 1059, 1060, 1061]);

/**
 * Rewrite a PSD without its personal image resources. Pixels, layers, colour profile, resolution and the thumbnail are
 * kept byte for byte. Metadata kept inside individual layers or placed (smart object) files is not reached.
 */
export const cleanPsd: MetadataCleaner = async ({ source, output }) => {
  const file = await open(source);
  try {
    const head = await readAt(file, { position: 0, length: 30 });
    if (head.toString('latin1', 0, 4) !== '8BPS') throw new Error('Expected a PSD file.');
    const at = 30 + head.readUInt32BE(26);
    const size = (await readAt(file, { position: at, length: 4 })).readUInt32BE(0);
    const end = at + 4 + size;
    if (end > (await file.stat()).size) throw new Error('Damaged PSD resources.');
    const section = await readAt(file, { position: at + 4, length: size });
    const kept = Buffer.concat(resourcesOf(section).filter(({ id }) => !personal.has(id)).map(({ bytes }) => bytes));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(kept.length);
    // The layers and pixels, which are nearly all of the file, pass through without being held.
    await writePieces(output, file, [{ start: 0, bytes: at }, length, kept, { start: end, bytes: (await file.stat()).size - end }]);
    return output;
  } finally { await file.close(); }
};

/** `8BIM`, an id, a padded Pascal name, a size and padded data. Anything else means the section is not understood. */
function resourcesOf(section: Buffer) {
  const blocks: { id: number; bytes: Buffer }[] = [];
  for (let at = 0; at < section.length;) {
    if (section.toString('latin1', at, at + 4) !== '8BIM') throw new Error('Unknown PSD resource.');
    const sizeAt = at + 6 + ((section.readUInt8(at + 6) + 2) & ~1);
    const size = section.readUInt32BE(sizeAt);
    const next = sizeAt + 4 + size + (size & 1);
    if (next > section.length) throw new Error('Damaged PSD resource.');
    blocks.push({ id: section.readUInt16BE(at + 4), bytes: section.subarray(at, next) });
    at = next;
  }
  return blocks;
}
