import { ContainerFault, MetadataFault, startsWith, tiffStart } from './faults.js';
import { scrubTiff, tiffLeaks } from './tiff.js';

/** VP8X flag bits for the metadata chunks. */
const flag = { exif: 0x08, xmp: 0x04 } as const;
/** `next` is where the following chunk starts: after the payload and its pad byte when the size is odd. */
type Chunk = { type: string; start: number; data: number; end: number; next: number };

/**
 * Remove location from a WebP without decoding it. The EXIF chunk is scrubbed in place (or dropped when `dropExif` is
 * set or the block cannot be edited safely; a stray `Exif\0\0` prefix is kept as it is) and the XMP chunk is dropped.
 * The VP8X flags then match the chunks that are left, the RIFF size is recomputed, and anything after the RIFF data is
 * cut off. Throws `ContainerFault` for a WebP whose chunk structure cannot be read.
 */
export function scrubWebp(bytes: Buffer, dropExif: boolean): Buffer {
  const kept = walk(bytes).flatMap(chunk => output(bytes, chunk, dropExif));
  const result = Buffer.concat([bytes.subarray(0, 12), ...kept.map(chunk => chunk.bytes)]);
  result.writeUInt32LE(result.length - 8, 4);
  // VP8X, always the first chunk when present, holds the flags byte right after its 8-byte chunk header.
  if (kept[0]?.type === 'VP8X' && result.length > 20) {
    let flags = (result[20] ?? 0) & ~flag.xmp;
    if (!kept.some(chunk => chunk.type === 'EXIF')) flags &= ~flag.exif;
    result[20] = flags;
  }
  return result;
}

/** What location metadata a WebP still holds; an unreadable WebP counts as a leak. */
export function webpLeaks(bytes: Buffer): string[] {
  let chunks: Chunk[];
  try { chunks = walk(bytes); }
  catch (error) { return ['unreadable WebP (' + (error as Error).message + ')']; }
  const found = chunks.flatMap(chunk => {
    if (chunk.type === 'XMP ') return ['WebP XMP chunk'];
    return chunk.type === 'EXIF' ? tiffLeaks(payloadTiff(bytes, chunk)) : [];
  });
  return bytes.readUInt32LE(4) + 8 === bytes.length ? found : [...found, 'data after the RIFF chunk'];
}

function payloadTiff(bytes: Buffer, chunk: Chunk) {
  const payload = bytes.subarray(chunk.data, chunk.end);
  return payload.subarray(tiffStart(payload));
}

function output(bytes: Buffer, chunk: Chunk, dropExif: boolean): { type: string; bytes: Buffer }[] {
  if (chunk.type === 'XMP ' || (chunk.type === 'EXIF' && dropExif)) return [];
  if (chunk.type !== 'EXIF') return [{ type: chunk.type, bytes: padded(bytes, chunk) }];
  try {
    const scrubbed = Buffer.from(padded(bytes, chunk));
    scrubTiff(payloadTiff(bytes, chunk)).copy(scrubbed, chunk.data - chunk.start + tiffStart(bytes.subarray(chunk.data, chunk.end)));
    return [{ type: chunk.type, bytes: scrubbed }];
  } catch (error) {
    if (error instanceof MetadataFault) return [];
    throw error;
  }
}

/** The chunk with its pad byte, adding the pad a writer left out at the very end of the file. */
function padded(bytes: Buffer, chunk: Chunk) {
  const body = bytes.subarray(chunk.start, chunk.next);
  return body.length % 2 ? Buffer.concat([body, Buffer.alloc(1)]) : body;
}

/** Every chunk inside the RIFF size, bounds-checked. */
function walk(bytes: Buffer): Chunk[] {
  if (bytes.length < 12 || !startsWith(bytes, 0, 'RIFF') || !startsWith(bytes, 8, 'WEBP')) throw new ContainerFault('no WebP header');
  const total = bytes.readUInt32LE(4) + 8;
  if (total < 12 || total > bytes.length) throw new ContainerFault('RIFF size out of bounds');
  const chunks: Chunk[] = [];
  for (let at = 12; at < total;) {
    if (at + 8 > total) throw new ContainerFault('truncated chunk at ' + at);
    const size = bytes.readUInt32LE(at + 4);
    const end = at + 8 + size;
    if (end > total) throw new ContainerFault('truncated chunk at ' + at);
    const next = Math.min(end + (size % 2), total);
    chunks.push({ type: bytes.toString('latin1', at, at + 4), start: at, data: at + 8, end, next });
    at = next;
  }
  if (!chunks.length) throw new ContainerFault('no image chunk');
  return chunks;
}
