import { readFile, writeFile } from 'node:fs/promises';
import type { MetadataCleaner } from '../craft/metadata.js';

/** Image resources that say who, when, where or with what: captions, IPTC, URLs, EXIF, XMP and the caption digest. */
const personal = new Set([1008, 1020, 1028, 1035, 1054, 1058, 1059, 1060, 1061]);

/**
 * Rewrite a PSD without its personal image resources. Pixels, layers, colour profile, resolution and the thumbnail are
 * kept byte for byte. Metadata kept inside individual layers or placed (smart object) files is not reached.
 */
export const cleanPsd: MetadataCleaner = async ({ source, output }) => {
  const psd = await readFile(source);
  if (psd.toString('latin1', 0, 4) !== '8BPS') throw new Error('Expected a PSD file.');
  const at = 30 + psd.readUInt32BE(26);
  const end = at + 4 + psd.readUInt32BE(at);
  if (end > psd.length) throw new Error('Damaged PSD resources.');
  const kept = Buffer.concat(resourcesOf(psd.subarray(at + 4, end)).filter(({ id }) => !personal.has(id)).map(({ bytes }) => bytes));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(kept.length);
  await writeFile(output, Buffer.concat([psd.subarray(0, at), length, kept, psd.subarray(end)]), { flag: 'wx', mode: 0o600 });
  return output;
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
