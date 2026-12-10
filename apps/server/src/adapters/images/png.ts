import { crc32 } from 'node:zlib';
import { ContainerFault, MetadataFault, tiffStart } from './faults.js';
import { scrubTiff, tiffLeaks } from './tiff.js';

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const textChunks = new Set(['tEXt', 'zTXt', 'iTXt']);
/** Text keywords that hold XMP, raw EXIF/IPTC profiles or GPS values. */
const flaggedKeyword = /^(?:XML:com\.adobe\.xmp|Raw profile type .*)$|gps/i;
/** Readable text that holds XMP or GPS values, whatever its keyword. Compressed text is never inflated. */
const flaggedText = /xmpmeta|exif:GPS|GPSLatitude|GPSLongitude/i;
type Chunk = { type: string; start: number; data: number; end: number };
type Kind = 'keep' | 'drop' | 'exif';

/**
 * Remove location from a PNG without decoding it. An `eXIf` chunk is scrubbed in place and gets a new CRC (or is
 * dropped when `dropExif` is set or the block cannot be edited safely). Text chunks holding XMP, raw EXIF/IPTC/XMP
 * profiles or GPS keywords are dropped, and anything after `IEND` is cut off. Throws `ContainerFault` for a PNG whose
 * chunk structure cannot be read.
 */
export function scrubPng(bytes: Buffer, dropExif: boolean): Buffer {
  return Buffer.concat([signature, ...walk(bytes).flatMap(chunk => output(bytes, chunk, dropExif))]);
}

/** What location metadata a PNG still holds; an unreadable PNG counts as a leak. */
export function pngLeaks(bytes: Buffer): string[] {
  let chunks: Chunk[];
  try { chunks = walk(bytes); }
  catch (error) { return ['unreadable PNG (' + (error as Error).message + ')']; }
  const found = chunks.flatMap(chunk => chunkLeaks(bytes, chunk));
  return chunks.at(-1)?.end === bytes.length ? found : [...found, 'data after IEND'];
}

function chunkLeaks(bytes: Buffer, chunk: Chunk) {
  const kind = classify(bytes, chunk);
  if (kind === 'drop') return ['PNG ' + chunk.type + ' chunk'];
  if (kind === 'keep') return [];
  if (crc32(bytes.subarray(chunk.start + 4, chunk.end - 4)) !== bytes.readUInt32BE(chunk.end - 4)) return ['eXIf chunk with a bad CRC'];
  const payload = bytes.subarray(chunk.data, chunk.end - 4);
  return tiffLeaks(payload.subarray(tiffStart(payload)));
}

function output(bytes: Buffer, chunk: Chunk, dropExif: boolean): Buffer[] {
  const kind = classify(bytes, chunk);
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

function classify(bytes: Buffer, chunk: Chunk): Kind {
  if (chunk.type === 'eXIf') return 'exif';
  if (!textChunks.has(chunk.type)) return 'keep';
  const data = bytes.subarray(chunk.data, chunk.end - 4);
  const keywordEnd = data.indexOf(0);
  const keyword = data.toString('latin1', 0, keywordEnd < 0 ? Math.min(data.length, 80) : keywordEnd);
  if (flaggedKeyword.test(keyword)) return 'drop';
  return readable(chunk.type, data, keywordEnd) && flaggedText.test(data.toString('latin1')) ? 'drop' : 'keep';
}

/** tEXt is always plain; iTXt is plain when its compression flag, right after the keyword, is 0. */
function readable(type: string, data: Buffer, keywordEnd: number) {
  return type === 'tEXt' || (type === 'iTXt' && data[keywordEnd + 1] === 0);
}

function build(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, check]);
}

/** Every chunk up to and including IEND, bounds-checked. CRCs are not checked here; the Library decode is the backstop. */
function walk(bytes: Buffer): Chunk[] {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(signature)) throw new ContainerFault('no PNG signature');
  const chunks: Chunk[] = [];
  for (let at = 8; ;) {
    if (at + 12 > bytes.length) throw new ContainerFault('truncated chunk at ' + at);
    const length = bytes.readUInt32BE(at);
    const end = at + 12 + length;
    if (length > 0x7fffffff || end > bytes.length) throw new ContainerFault('truncated chunk at ' + at);
    const chunk = { type: bytes.toString('latin1', at + 4, at + 8), start: at, data: at + 8, end };
    chunks.push(chunk);
    if (chunk.type === 'IEND') return chunks;
    at = end;
  }
}
