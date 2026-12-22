import { crc32 } from 'node:zlib';
import { ContainerFault, MetadataFault, limits, tiffStart } from './faults.js';
import { scrubTiff, tiffLeaks } from './tiff.js';

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Chunks that hold the image, its colour, transparency, layout and animation. Every other chunk goes, text included. */
const kept = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'iCCP', 'sRGB', 'gAMA', 'cHRM', 'cICP', 'mDCv', 'cLLi', 'tRNS', 'bKGD', 'sBIT',
  'pHYs', 'sPLT', 'hIST', 'acTL', 'fcTL', 'fdAT']);
type Chunk = { type: string; start: number; data: number; end: number };
type Kind = 'keep' | 'drop' | 'exif';

/**
 * Remove location from a PNG without decoding it. Only image, colour, transparency, layout and animation chunks are
 * kept, plus `eXIf`, which is scrubbed in place and gets a new CRC (or is dropped when `dropExif` is set or the block
 * cannot be edited safely). Every text chunk, private chunk and anything after `IEND` goes. Throws `ContainerFault` for
 * a PNG whose chunk structure cannot be read.
 */
export function scrubPng(bytes: Buffer, dropExif: boolean): Buffer {
  return Buffer.concat([signature, ...walk(bytes).flatMap(chunk => output(bytes, chunk, dropExif))]);
}

/** What a PNG holds beyond the allowlist; an unreadable PNG counts as a leak. */
export function pngLeaks(bytes: Buffer): string[] {
  let chunks: Chunk[];
  try { chunks = walk(bytes); }
  catch (error) { return ['unreadable PNG (' + (error as Error).message + ')']; }
  const found = chunks.flatMap(chunk => chunkLeaks(bytes, chunk));
  return chunks.at(-1)?.end === bytes.length ? found : [...found, 'data after IEND'];
}

function chunkLeaks(bytes: Buffer, chunk: Chunk) {
  const kind = classify(chunk);
  if (kind === 'drop') return ['PNG ' + chunk.type + ' chunk'];
  if (kind === 'keep') return [];
  if (crc32(bytes.subarray(chunk.start + 4, chunk.end - 4)) !== bytes.readUInt32BE(chunk.end - 4)) return ['eXIf chunk with a bad CRC'];
  const payload = bytes.subarray(chunk.data, chunk.end - 4);
  return tiffLeaks(payload.subarray(tiffStart(payload)));
}

function output(bytes: Buffer, chunk: Chunk, dropExif: boolean): Buffer[] {
  const kind = classify(chunk);
  if (kind === 'keep') return [bytes.subarray(chunk.start, chunk.end)];
  if (kind === 'drop' || dropExif) return [];
  const payload = bytes.subarray(chunk.data, chunk.end - 4);
  const start = tiffStart(payload);
  try {
    return [build(chunk.type, Buffer.concat([payload.subarray(0, start), scrubTiff(payload.subarray(start))]))];
  } catch (error) {
    if (error instanceof MetadataFault) return [];
    throw error;
  }
}

function classify(chunk: Chunk): Kind {
  if (chunk.type === 'eXIf') return 'exif';
  return kept.has(chunk.type) ? 'keep' : 'drop';
}

function build(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, check]);
}

/** Every chunk up to and including IEND, bounds-checked and capped. CRCs are not checked here; the Library decode is the backstop. */
function walk(bytes: Buffer): Chunk[] {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(signature)) throw new ContainerFault('no PNG signature');
  const chunks: Chunk[] = [];
  for (let at = 8; ;) {
    const chunk = readChunk(bytes, at);
    chunks.push(chunk);
    if (chunks.length > limits.pieces) throw new ContainerFault('too many chunks');
    if (chunk.type === 'IEND') {
      if (chunk.end - chunk.start !== 12) throw new ContainerFault('IEND with data at ' + at);
      return counted(chunks);
    }
    at = chunk.end;
  }
}

function readChunk(bytes: Buffer, at: number): Chunk {
  if (at + 12 > bytes.length) throw new ContainerFault('truncated chunk at ' + at);
  const length = bytes.readUInt32BE(at);
  const end = at + 12 + length;
  if (length > 0x7fffffff || end > bytes.length) throw new ContainerFault('truncated chunk at ' + at);
  return { type: bytes.toString('latin1', at + 4, at + 8), start: at, data: at + 8, end };
}

function counted(chunks: Chunk[]) {
  if (chunks.filter(chunk => chunk.type === 'eXIf').length > limits.exifBlocks) throw new ContainerFault('too many EXIF blocks');
  return chunks;
}
