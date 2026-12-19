import { ContainerFault, MetadataFault, limits, startsWith, tiffStart } from './faults.js';
import { scrubTiff, tiffLeaks } from './tiff.js';

/** VP8X flag bits for the metadata chunks. */
const flag = { exif: 0x08, xmp: 0x04 } as const;
/** Chunks that hold the image, its colour, alpha and animation. EXIF is kept too, scrubbed. Everything else goes. */
const kept = new Set(['VP8 ', 'VP8L', 'VP8X', 'ICCP', 'ALPH', 'ANIM', 'ANMF']);
/** What an animation frame may hold after its 16-byte frame header. */
const frameKept = new Set(['ALPH', 'VP8 ', 'VP8L']);
const frameHeader = 16;
/** `next` is where the following chunk starts: after the payload and its pad byte when the size is odd. */
type Chunk = { type: string; start: number; data: number; end: number; next: number };
type Span = { from: number; to: number };

/**
 * Remove location from a WebP without decoding it. Only image, colour, alpha and animation chunks are kept, and each
 * animation frame keeps only its image data. The EXIF chunk is scrubbed in place (or dropped when `dropExif` is set or
 * the block cannot be edited safely; a stray `Exif\0\0` prefix is kept as it is). The VP8X flags then match the chunks
 * that are left, the RIFF size is recomputed, and anything after the RIFF data is cut off. Throws `ContainerFault` for
 * a WebP whose chunk structure cannot be read, including a VP8X chunk that is not first or not 10 bytes long.
 */
export function scrubWebp(bytes: Buffer, dropExif: boolean): Buffer {
  const kept = walk(bytes).flatMap(chunk => output(bytes, chunk, dropExif));
  const result = Buffer.concat([bytes.subarray(0, 12), ...kept.map(chunk => chunk.bytes)]);
  result.writeUInt32LE(result.length - 8, 4);
  // `walk` proved VP8X is first and 10 bytes long, so its flags byte sits right after the 12-byte RIFF header and its own 8.
  if (kept[0]?.type === 'VP8X') {
    let flags = (result[20] ?? 0) & ~flag.xmp;
    if (!kept.some(chunk => chunk.type === 'EXIF')) flags &= ~flag.exif;
    result[20] = flags;
  }
  return result;
}

/** What a WebP holds beyond the allowlist; an unreadable WebP counts as a leak. */
export function webpLeaks(bytes: Buffer): string[] {
  let chunks: Chunk[];
  try { chunks = walk(bytes); }
  catch (error) { return ['unreadable WebP (' + (error as Error).message + ')']; }
  const found = chunks.flatMap(chunk => {
    if (chunk.type === 'EXIF') return tiffLeaks(payloadTiff(bytes, chunk));
    if (chunk.type === 'ANMF') return frameChunks(bytes, chunk).filter(inner => !frameKept.has(inner.type)).map(inner => 'WebP frame ' + inner.type + ' chunk');
    return kept.has(chunk.type) ? [] : ['WebP ' + chunk.type + ' chunk'];
  });
  const flags = chunks[0]?.type === 'VP8X' ? bytes[20] ?? 0 : 0;
  const marked = flags & flag.xmp ? [...found, 'VP8X XMP flag'] : found;
  return bytes.readUInt32LE(4) + 8 === bytes.length ? marked : [...marked, 'data after the RIFF chunk'];
}

function payloadTiff(bytes: Buffer, chunk: Chunk) {
  const payload = bytes.subarray(chunk.data, chunk.end);
  return payload.subarray(tiffStart(payload));
}

function output(bytes: Buffer, chunk: Chunk, dropExif: boolean): { type: string; bytes: Buffer }[] {
  if (chunk.type === 'ANMF') return [{ type: chunk.type, bytes: frame(bytes, chunk) }];
  if (chunk.type !== 'EXIF') return kept.has(chunk.type) ? [{ type: chunk.type, bytes: padded(bytes, chunk) }] : [];
  if (dropExif) return [];
  try {
    const scrubbed = Buffer.from(padded(bytes, chunk));
    scrubTiff(payloadTiff(bytes, chunk)).copy(scrubbed, chunk.data - chunk.start + tiffStart(bytes.subarray(chunk.data, chunk.end)));
    return [{ type: chunk.type, bytes: scrubbed }];
  } catch (error) {
    if (error instanceof MetadataFault) return [];
    throw error;
  }
}

/** An animation frame rebuilt with its frame header and image chunks only, and its size fixed to match. */
function frame(bytes: Buffer, chunk: Chunk) {
  const inner = frameChunks(bytes, chunk).filter(item => frameKept.has(item.type)).map(item => padded(bytes, item));
  const body = Buffer.concat([bytes.subarray(chunk.data, chunk.data + frameHeader), ...inner]);
  const head = Buffer.alloc(8);
  head.write('ANMF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

function frameChunks(bytes: Buffer, chunk: Chunk) {
  if (chunk.end - chunk.data < frameHeader) throw new ContainerFault('animation frame too short at ' + chunk.start);
  return chunksIn(bytes, { from: chunk.data + frameHeader, to: chunk.end });
}

/** The chunk with its pad byte, adding the pad a writer left out at the very end of its parent. */
function padded(bytes: Buffer, chunk: Chunk) {
  const body = bytes.subarray(chunk.start, chunk.next);
  return body.length % 2 ? Buffer.concat([body, Buffer.alloc(1)]) : body;
}

/** Every chunk inside the RIFF size, bounds-checked and capped, with each animation frame's chunks checked too. */
function walk(bytes: Buffer): Chunk[] {
  if (bytes.length < 12 || !startsWith(bytes, 0, 'RIFF') || !startsWith(bytes, 8, 'WEBP')) throw new ContainerFault('no WebP header');
  const total = bytes.readUInt32LE(4) + 8;
  if (total < 12 || total > bytes.length) throw new ContainerFault('RIFF size out of bounds');
  const chunks = chunksIn(bytes, { from: 12, to: total });
  if (!chunks.length) throw new ContainerFault('no image chunk');
  checkExtendedHeader(chunks);
  return counted(bytes, chunks);
}

function checkExtendedHeader(chunks: Chunk[]) {
  for (const [at, chunk] of chunks.entries()) {
    if (chunk.type === 'VP8X' && (at > 0 || chunk.end - chunk.data !== 10)) throw new ContainerFault('VP8X is not a 10-byte first chunk');
  }
}

function counted(bytes: Buffer, chunks: Chunk[]) {
  const frames = chunks.filter(chunk => chunk.type === 'ANMF').reduce((sum, chunk) => sum + frameChunks(bytes, chunk).length, 0);
  if (chunks.length + frames > limits.pieces) throw new ContainerFault('too many chunks');
  if (chunks.filter(chunk => chunk.type === 'EXIF').length > limits.exifBlocks) throw new ContainerFault('too many EXIF blocks');
  return chunks;
}

function chunksIn(bytes: Buffer, span: Span): Chunk[] {
  const chunks: Chunk[] = [];
  for (let at = span.from; at < span.to;) {
    if (at + 8 > span.to) throw new ContainerFault('truncated chunk at ' + at);
    const size = bytes.readUInt32LE(at + 4);
    const end = at + 8 + size;
    if (end > span.to) throw new ContainerFault('truncated chunk at ' + at);
    const next = Math.min(end + (size % 2), span.to);
    chunks.push({ type: bytes.toString('latin1', at, at + 4), start: at, data: at + 8, end, next });
    if (chunks.length > limits.pieces) throw new ContainerFault('too many chunks');
    at = next;
  }
  return chunks;
}
