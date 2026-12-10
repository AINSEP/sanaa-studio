import { MetadataFault } from './faults.js';

/** Byte sizes of the classic TIFF field types. Any other type (BigTIFF's 8-byte types included) is refused. */
const typeSizes: Readonly<Record<number, number>> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
const tag = { gps: 0x8825, exif: 0x8769, interop: 0xa005, subIfds: 0x014a, thumbnail: 0x0201, thumbnailLength: 0x0202 } as const;
/** Entries removed with their values: maker notes, and XMP, IPTC and Photoshop blocks embedded in EXIF. */
const removedValues = new Set([0x927c, 0x02bc, 0x83bb, 0x8649]);
const thumbnailTags = new Set<number>([tag.thumbnail, tag.thumbnailLength]);
const limits = { ifds: 16, entries: 512, subIfds: 16 };
/** A thumbnail JPEG holding any of these markers carries its own metadata: APP1 (EXIF, XMP), APP2 (MPF) or APP13 (IPTC). */
const thumbnailMarkers = [Buffer.from([0xff, 0xe1]), Buffer.from([0xff, 0xe2]), Buffer.from([0xff, 0xed])];

type Tiff = { bytes: Buffer; little: boolean };
type Entry = { at: number; tag: number; type: number; size: number; value: number };
type Ifd = { offset: number; end: number; next: number; entries: Entry[]; gps: boolean };
type Range = { start: number; end: number };
type Pending = { offset: number; gps: boolean };
type Thumbnail = { range: Range; dirty: boolean };

/**
 * Remove location from one EXIF (TIFF) block without moving anything: the result has the same length and every offset
 * that stays still points at the same bytes. GPS pointers, maker notes and embedded XMP, IPTC and Photoshop blocks lose
 * their directory entries (later entries shift left and the freed bytes are zeroed), and the GPS directory and every
 * removed value are zeroed. A thumbnail that carries its own metadata is zeroed with its entries. Everything else, such
 * as capture date, camera settings and orientation, is kept. Throws `MetadataFault` when the block cannot be edited
 * safely: loops, too many directories or entries, unknown types, out-of-bounds offsets, or removed bytes that overlap
 * bytes that stay. The input is never changed.
 */
export function scrubTiff(source: Buffer): Buffer {
  const tiff = open(Buffer.from(source));
  const { ifds, removed, zero } = plan(tiff);
  for (const range of zero) tiff.bytes.fill(0, range.start, range.end);
  for (const ifd of ifds) if (!ifd.gps) rewrite(tiff, ifd, ifd.entries.filter(entry => !removed.has(entry)));
  return tiff.bytes;
}

/** What location metadata an EXIF block still holds; an unreadable block counts as a leak. */
export function tiffLeaks(bytes: Buffer): string[] {
  try {
    const tiff = open(bytes);
    return walk(tiff).flatMap(ifd => ifdLeaks(tiff, ifd));
  } catch (error) {
    if (error instanceof MetadataFault) return ['unreadable EXIF (' + error.message + ')'];
    throw error;
  }
}

function ifdLeaks(tiff: Tiff, ifd: Ifd) {
  if (ifd.gps) return ['GPS directory'];
  const found = ifd.entries.filter(entry => entry.tag === tag.gps || removedValues.has(entry.tag)).map(entry => 'EXIF tag 0x' + entry.tag.toString(16));
  return thumbnail(tiff, ifd)?.dirty ? [...found, 'thumbnail metadata'] : found;
}

function fault(message: string): never { throw new MetadataFault(message); }

function open(bytes: Buffer): Tiff {
  const order = bytes.toString('latin1', 0, 2);
  if (bytes.length < 8 || (order !== 'II' && order !== 'MM')) fault('no TIFF header');
  const tiff = { bytes, little: order === 'II' };
  if (u16(tiff, 2) !== 42) fault('not classic TIFF');
  return tiff;
}

function within(tiff: Tiff, at: number, length: number) {
  if (!Number.isSafeInteger(at + length) || at < 0 || length < 0 || at + length > tiff.bytes.length) fault('offset out of bounds');
}
function u16(tiff: Tiff, at: number) {
  within(tiff, at, 2);
  return tiff.little ? tiff.bytes.readUInt16LE(at) : tiff.bytes.readUInt16BE(at);
}
function u32(tiff: Tiff, at: number) {
  within(tiff, at, 4);
  return tiff.little ? tiff.bytes.readUInt32LE(at) : tiff.bytes.readUInt32BE(at);
}
function put16(tiff: Tiff, at: number, value: number) {
  if (tiff.little) tiff.bytes.writeUInt16LE(value, at);
  else tiff.bytes.writeUInt16BE(value, at);
}
function put32(tiff: Tiff, at: number, value: number) {
  if (tiff.little) tiff.bytes.writeUInt32LE(value, at);
  else tiff.bytes.writeUInt32BE(value, at);
}

/** Every directory reachable from IFD0: the next-IFD chain, Exif, Interop, SubIFDs and GPS. GPS links are not followed. */
function walk(tiff: Tiff): Ifd[] {
  const visited = new Set<number>();
  const ifds: Ifd[] = [];
  const queue: Pending[] = [{ offset: u32(tiff, 4), gps: false }];
  for (let item = queue.shift(); item; item = queue.shift()) {
    if (item.offset === 0) continue;
    if (visited.has(item.offset)) fault('directories form a loop');
    if (ifds.length >= limits.ifds) fault('too many directories');
    visited.add(item.offset);
    const ifd = readIfd(tiff, item);
    ifds.push(ifd);
    if (!ifd.gps) queue.push({ offset: ifd.next, gps: false }, ...ifd.entries.flatMap(entry => children(tiff, entry)));
  }
  return ifds;
}

function readIfd(tiff: Tiff, { offset, gps }: Pending): Ifd {
  const count = u16(tiff, offset);
  if (count > limits.entries) fault('too many entries');
  const end = offset + 2 + count * 12 + 4;
  within(tiff, offset, end - offset);
  const entries = Array.from({ length: count }, (_, index) => readEntry(tiff, offset + 2 + index * 12));
  return { offset, end, next: u32(tiff, end - 4), entries, gps };
}

function readEntry(tiff: Tiff, at: number): Entry {
  const type = u16(tiff, at + 2);
  const unit = typeSizes[type];
  if (!unit) fault('unknown field type ' + type);
  const size = unit * u32(tiff, at + 4);
  const value = size <= 4 ? at + 8 : u32(tiff, at + 8);
  within(tiff, value, size);
  return { at, tag: u16(tiff, at), type, size, value };
}

function children(tiff: Tiff, entry: Entry): Pending[] {
  if (entry.tag === tag.exif || entry.tag === tag.interop || entry.tag === tag.gps) {
    return pointers(tiff, entry, 1).map(offset => ({ offset, gps: entry.tag === tag.gps }));
  }
  return entry.tag === tag.subIfds ? pointers(tiff, entry, limits.subIfds).map(offset => ({ offset, gps: false })) : [];
}

function pointers(tiff: Tiff, entry: Entry, max: number) {
  const count = entry.size / 4;
  if ((entry.type !== 4 && entry.type !== 13) || count < 1 || count > max) fault('malformed directory pointer');
  return Array.from({ length: count }, (_, index) => u32(tiff, entry.value + index * 4));
}

/** An IFD's embedded JPEG thumbnail, if it has one. */
function thumbnail(tiff: Tiff, ifd: Ifd): Thumbnail | undefined {
  const start = ifd.entries.find(entry => entry.tag === tag.thumbnail);
  const length = ifd.entries.find(entry => entry.tag === tag.thumbnailLength);
  if (ifd.gps || (!start && !length)) return undefined;
  if (!start || !length) fault('thumbnail without an offset or length');
  const range = { start: number(tiff, start), end: number(tiff, start) + number(tiff, length) };
  within(tiff, range.start, range.end - range.start);
  const bytes = tiff.bytes.subarray(range.start, range.end);
  return { range, dirty: thumbnailMarkers.some(marker => bytes.includes(marker)) };
}

function number(tiff: Tiff, entry: Entry) {
  if (entry.size === 2 && entry.type === 3) return u16(tiff, entry.value);
  if (entry.size === 4 && entry.type === 4) return u32(tiff, entry.value);
  return fault('malformed thumbnail field');
}

/** Which entries go, which bytes are zeroed, and proof that no zeroed byte belongs to anything that stays. */
function plan(tiff: Tiff) {
  const ifds = walk(tiff);
  const removed = new Set<Entry>();
  const ranges = { zero: [] as Range[], keep: [] as Range[] };
  for (const ifd of ifds) sortIfd({ tiff, ifd, removed, ranges });
  for (const zeroed of ranges.zero) {
    if (ranges.keep.some(kept => zeroed.start < kept.end && kept.start < zeroed.end)) fault('removed bytes overlap kept bytes');
  }
  return { ifds, removed, zero: ranges.zero };
}

function sortIfd({ tiff, ifd, removed, ranges }: { tiff: Tiff; ifd: Ifd; removed: Set<Entry>; ranges: { zero: Range[]; keep: Range[] } }) {
  (ifd.gps ? ranges.zero : ranges.keep).push({ start: ifd.offset, end: ifd.end });
  const image = thumbnail(tiff, ifd);
  if (image) pick(ranges, image.dirty).push(image.range);
  const dirtyThumbnail = image?.dirty ?? false;
  for (const entry of ifd.entries) {
    const goes = removes({ ifd, entry, dirtyThumbnail });
    if (goes) removed.add(entry);
    if (entry.size > 4) pick(ranges, goes).push({ start: entry.value, end: entry.value + entry.size });
  }
}

function pick(ranges: { zero: Range[]; keep: Range[] }, zeroed: boolean) {
  return zeroed ? ranges.zero : ranges.keep;
}

/** Every GPS entry goes, as do the GPS pointer, metadata blocks, and the pointers to a thumbnail that carries metadata. */
function removes({ ifd, entry, dirtyThumbnail }: { ifd: Ifd; entry: Entry; dirtyThumbnail: boolean }) {
  return ifd.gps || entry.tag === tag.gps || removedValues.has(entry.tag) || (dirtyThumbnail && thumbnailTags.has(entry.tag));
}

/** Write the kept entries back in order, move the next-IFD offset up and zero the freed tail. */
function rewrite(tiff: Tiff, ifd: Ifd, kept: Entry[]) {
  if (kept.length === ifd.entries.length) return;
  const table = Buffer.concat(kept.map(entry => tiff.bytes.subarray(entry.at, entry.at + 12)));
  put16(tiff, ifd.offset, kept.length);
  table.copy(tiff.bytes, ifd.offset + 2);
  const next = ifd.offset + 2 + table.length;
  put32(tiff, next, ifd.next);
  tiff.bytes.fill(0, next + 4, ifd.end);
}
