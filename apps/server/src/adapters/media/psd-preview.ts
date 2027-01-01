import type { FileHandle } from 'node:fs/promises';
import sharp from 'sharp';
import { openMediaFile } from './inspect.js';

/** The longest edge a flattened image is sampled down to. */
const sampleEdge = 2048;
const maxSide = 30_000;
const maxThumbnailBytes = 8 * 1024 * 1024;
const maxResources = 4_000;

type Header = { channels: number; height: number; width: number; depth: number; mode: number };
/** One row of one channel of the flattened image. */
type Row = (channel: number, y: number) => Promise<Buffer>;

class Unreadable extends Error {}

/**
 * Sample the flattened image at the end of the PSD (8-bit RGB or grayscale, raw or PackBits) without an engine.
 * Read only the rows we sample. The tiny JPEG in resource 1036 is a fallback when the composite is unreadable.
 * A file with neither usable picture has no preview.
 */
export async function psdPreview(path: string): Promise<Buffer | undefined> {
  const file = await openMediaFile(path);
  try {
    return await preview(file);
  } catch (error) {
    if (error instanceof Unreadable) return undefined;
    throw error;
  } finally { await file.close(); }
}

async function preview(file: FileHandle) {
  const head = await take(file, 0, 30);
  const header = headerOf(head);
  const resources = 30 + head.readUInt32BE(26);
  const end = resources + 4 + await length(file, resources);
  const blocks = await pictureResources(file, { start: resources + 4, end });
  const thumbnail = blocks.get(1036);
  const fallback = () => thumbnail && jpegIn(file, thumbnail.position, thumbnail.size);
  if (await placeholder(file, blocks.get(1057))) return fallback();
  try {
    const picture = await flattened(file, header, end + 4 + await length(file, end));
    if (picture) return picture;
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
  }
  return fallback();
}

async function take(file: FileHandle, position: number, size: number) {
  const buffer = Buffer.alloc(size);
  const { bytesRead } = await file.read(buffer, 0, size, position);
  if (bytesRead !== size) throw new Unreadable();
  return buffer;
}
async function length(file: FileHandle, position: number) { return (await take(file, position, 4)).readUInt32BE(0); }

function headerOf(head: Buffer): Header {
  const header = { channels: head.readUInt16BE(12), height: head.readUInt32BE(14), width: head.readUInt32BE(18),
    depth: head.readUInt16BE(22), mode: head.readUInt16BE(24) };
  const sides = [header.width, header.height].every(side => side >= 1 && side <= maxSide);
  if (head.toString('latin1', 0, 4) !== '8BPS' || head.readUInt16BE(4) !== 1 || header.channels > 56 || !sides) throw new Unreadable();
  return header;
}

type Resource = { position: number; size: number };

/** Without Maximize Compatibility the version resource marks a white placeholder as having no real merged data. */
async function placeholder(file: FileHandle, version?: Resource) {
  if (!version || version.size < 5) return false;
  const info = await take(file, version.position, 5);
  return info.readUInt32BE(0) === 1 && info[4] === 0;
}

/** Image resource blocks: `8BIM`, an id, a padded Pascal name, a size and padded data. */
async function pictureResources(file: FileHandle, { start, end }: { start: number; end: number }) {
  const blocks = new Map<number, Resource>();
  let at = start;
  for (let count = 0; count < maxResources && at + 12 <= end; count++) {
    const block = await take(file, at, 7);
    if (block.toString('latin1', 0, 4) !== '8BIM') break;
    const sizeAt = at + 6 + ((block[6]! + 2) & ~1);
    if (sizeAt + 4 > end) break;
    const size = await length(file, sizeAt);
    if (sizeAt + 4 + size > end) break;
    const id = block.readUInt16BE(4);
    if (id === 1036 || id === 1057) blocks.set(id, { position: sizeAt + 4, size });
    at = sizeAt + 4 + size + (size & 1);
  }
  return blocks;
}

/** A 28-byte header whose first field is 1 for JPEG, then the JPEG itself. */
async function jpegIn(file: FileHandle, position: number, size: number) {
  if (size < 30 || size > maxThumbnailBytes) return undefined;
  const data = await take(file, position, size);
  const jpeg = data.subarray(28);
  return data.readUInt32BE(0) === 1 && jpeg[0] === 0xff && jpeg[1] === 0xd8 ? jpeg : undefined;
}

async function flattened(file: FileHandle, header: Header, position: number) {
  const planes = header.depth === 8 ? planesOf(header) : undefined;
  if (!planes) return undefined;
  const compression = (await take(file, position, 2)).readUInt16BE(0);
  if (compression > 1) return undefined;
  const rows = compression ? await packedRows(file, header, position + 2) : plainRows(file, header, position + 2);
  return draw(header, planes, rows);
}

/** RGB or grayscale; further channels (transparency, saved selections) are left out. */
function planesOf({ mode, channels }: Header) {
  if (mode === 3 && channels >= 3) return 3;
  return mode === 1 && channels >= 1 ? 1 : undefined;
}

function plainRows(file: FileHandle, { width, height }: Header, start: number): Row {
  return (channel, y) => take(file, start + (channel * height + y) * width, width);
}

/** PackBits: a table of every row's packed size, then the rows. */
async function packedRows(file: FileHandle, { channels, height, width }: Header, start: number): Promise<Row> {
  const total = channels * height;
  const sizes = await take(file, start, total * 2);
  const offsets: number[] = [];
  for (let index = 0, at = start + total * 2; index < total; index++) {
    offsets.push(at);
    at += sizes.readUInt16BE(index * 2);
  }
  return async (channel, y) => {
    const index = channel * height + y;
    return unpack(await take(file, offsets[index]!, sizes.readUInt16BE(index * 2)), width);
  };
}

function unpack(packed: Buffer, width: number) {
  const row = Buffer.alloc(width);
  let to = 0;
  for (let from = 0; from < packed.length && to < width;) {
    const code = packed.readInt8(from++);
    if (code >= 0) {
      to += packed.copy(row, to, from, from + code + 1);
      from += code + 1;
    } else if (code > -128) {
      row.fill(packed[from++] ?? 0, to, Math.min(width, to + 1 - code));
      to += 1 - code;
    }
  }
  if (to < width) throw new Unreadable();
  return row;
}

async function draw({ width, height }: Header, planes: 1 | 3, row: Row) {
  const step = Math.max(1, Math.max(width, height) / sampleEdge);
  const sampled = (side: number) => Math.max(1, Math.round(side / step));
  const size = { width: sampled(width), height: sampled(height) };
  const pixels = Buffer.alloc(size.width * size.height * planes);
  for (let index = 0; index < size.height * planes; index++) {
    const channel = index % planes;
    const y = (index - channel) / planes;
    const source = await row(channel, Math.floor((y + 0.5) * height / size.height));
    for (let x = 0; x < size.width; x++) {
      pixels[(y * size.width + x) * planes + channel] = source[Math.floor((x + 0.5) * width / size.width)]!;
    }
  }
  return sharp(pixels, { raw: { ...size, channels: planes } }).jpeg({ quality: 80 }).toBuffer();
}
