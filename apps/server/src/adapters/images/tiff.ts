import { MetadataFault } from './faults.js';

/** Byte sizes of the classic TIFF field types. Any other type (BigTIFF's 8-byte types included) is refused. */
const typeSizes: Readonly<Record<number, number>> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };
type Kind = 'image' | 'exif' | 'interop';
/** The one directory each kind may link to: IFD0 to the Exif IFD, the Exif IFD to the Interop IFD. */
const links: Readonly<Record<Kind, { tag: number; kind: Kind } | undefined>> = {
  image: { tag: 0x8769, kind: 'exif' }, exif: { tag: 0xa005, kind: 'interop' }, interop: undefined,
};
const tags = (...list: number[]) => new Set(list);
/**
 * The tags each directory keeps: image description fields, capture time, exposure, lens and colour settings. Every
 * other tag goes, which covers GPS, maker notes, embedded XMP, IPTC and Photoshop blocks, DNG private data, GeoTIFF
 * fields, nested directories, free-text descriptions and comments, owner names and serial numbers.
 */
const kept: Readonly<Record<Kind, ReadonlySet<number>>> = {
  image: tags(0x0100, 0x0101, 0x0102, 0x0103, 0x0106, 0x010f, 0x0110, 0x0112, 0x0115, 0x011a, 0x011b, 0x011c, 0x0128, 0x0131, 0x0132,
    0x013b, 0x013e, 0x013f, 0x0211, 0x0212, 0x0213, 0x0214, 0x8298, 0x8769),
  exif: tags(0x829a, 0x829d, 0x8822, 0x8824, 0x8827, 0x8828, 0x8830, 0x8831, 0x8832, 0x8833, 0x9000, 0x9003, 0x9004, 0x9010, 0x9011,
    0x9012, 0x9101, 0x9102, 0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9206, 0x9207, 0x9208, 0x9209, 0x920a, 0x9214, 0x9290, 0x9291,
    0x9292, 0xa000, 0xa001, 0xa002, 0xa003, 0xa005, 0xa20e, 0xa20f, 0xa210, 0xa214, 0xa215, 0xa217, 0xa300, 0xa301, 0xa302, 0xa401,
    0xa402, 0xa403, 0xa404, 0xa405, 0xa406, 0xa407, 0xa408, 0xa409, 0xa40a, 0xa40c, 0xa432, 0xa433, 0xa434, 0xa460, 0xa500),
  interop: tags(0x0001, 0x0002, 0x1000, 0x1001, 0x1002),
};
const maxEntries = 512;
const header = { start: 0, end: 8 };

type Tiff = { bytes: Buffer; little: boolean };
type Entry = { at: number; tag: number; size: number; value: number };
type Ifd = { kind: Kind; offset: number; end: number; next: number; entries: Entry[] };
type Range = { start: number; end: number };

/**
 * Remove location from one EXIF (TIFF) block without moving anything: the result has the same length and every offset
 * that stays still points at the same bytes. IFD0, the Exif IFD and the Interop IFD keep only the tags on their
 * allowlist (later entries shift left), the link to IFD1 and its thumbnail is cut, and every byte that is not the
 * header, a kept directory or a kept value is zeroed, so unlinked directories and slack space go too. Throws
 * `MetadataFault` when the block cannot be edited safely: loops, duplicate tags, too many entries, unknown types,
 * offsets into the header or out of bounds, or kept values that overlap a directory. The input is never changed.
 */
export function scrubTiff(source: Buffer): Buffer {
  const tiff = open(Buffer.from(source));
  const ifds = walk(tiff);
  const keep = keptRanges(ifds);
  for (const ifd of ifds) rewrite(tiff, ifd);
  zeroOutside(tiff.bytes, keep);
  return tiff.bytes;
}

/** What the EXIF block holds beyond the allowlist, linked or not; an unreadable block counts as a leak. */
export function tiffLeaks(bytes: Buffer): string[] {
  try {
    const tiff = open(bytes);
    const ifds = walk(tiff);
    const found = ifds.flatMap(ifd => [...ifd.next ? ['linked directory after ' + ifd.kind] : [],
      ...ifd.entries.filter(entry => !kept[ifd.kind].has(entry.tag)).map(entry => 'EXIF tag 0x' + entry.tag.toString(16))]);
    return stray(bytes, keptRanges(ifds)) ? [...found, 'unreferenced EXIF bytes'] : found;
  } catch (error) {
    if (error instanceof MetadataFault) return ['unreadable EXIF (' + error.message + ')'];
    throw error;
  }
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

/** IFD0, then the Exif and Interop IFDs it links to. No other link (IFD1, GPS, SubIFDs) is followed. */
function walk(tiff: Tiff): Ifd[] {
  const ifds: Ifd[] = [];
  for (let item: { offset: number; kind: Kind } | undefined = { offset: u32(tiff, 4), kind: 'image' }; item;) {
    if (ifds.some(ifd => ifd.offset === item!.offset)) fault('directories form a loop');
    const ifd = readIfd(tiff, item.offset, item.kind);
    ifds.push(ifd);
    const link = links[ifd.kind];
    const entry = link && ifd.entries.find(candidate => candidate.tag === link.tag);
    item = link && entry ? { offset: pointer(tiff, entry), kind: link.kind } : undefined;
  }
  return ifds;
}

function readIfd(tiff: Tiff, offset: number, kind: Kind): Ifd {
  if (offset < header.end) fault('directory inside the header');
  const count = u16(tiff, offset);
  if (count > maxEntries) fault('too many entries');
  const end = offset + 2 + count * 12 + 4;
  within(tiff, offset, end - offset);
  const entries = Array.from({ length: count }, (_, index) => readEntry(tiff, offset + 2 + index * 12));
  if (new Set(entries.map(entry => entry.tag)).size !== entries.length) fault('duplicate tags');
  return { kind, offset, end, next: u32(tiff, end - 4), entries };
}

function readEntry(tiff: Tiff, at: number): Entry {
  const unit = typeSizes[u16(tiff, at + 2)];
  if (!unit) fault('unknown field type');
  const size = unit * u32(tiff, at + 4);
  const value = size <= 4 ? at + 8 : u32(tiff, at + 8);
  if (size > 4 && value < header.end) fault('value inside the header');
  within(tiff, value, size);
  return { at, tag: u16(tiff, at), size, value };
}

function pointer(tiff: Tiff, entry: Entry) {
  const type = u16(tiff, entry.at + 2);
  if ((type !== 4 && type !== 13) || entry.size !== 4) fault('malformed directory pointer');
  return u32(tiff, entry.value);
}

const keeps = (ifd: Ifd) => ifd.entries.filter(entry => kept[ifd.kind].has(entry.tag));
const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;

/** The header, each directory as it will be rewritten, and kept out-of-line values. No kept value may touch a directory. */
function keptRanges(ifds: Ifd[]): Range[] {
  const tables = ifds.map(ifd => ({ start: ifd.offset, end: ifd.end }));
  const values = ifds.flatMap(ifd => keeps(ifd).filter(entry => entry.size > 4).map(entry => ({ start: entry.value, end: entry.value + entry.size })));
  tables.forEach((table, index) => {
    if (tables.some((other, at) => at !== index && overlaps(table, other)) || values.some(value => overlaps(table, value))) fault('a directory overlaps kept data');
  });
  return [header, ...ifds.map(ifd => ({ start: ifd.offset, end: ifd.offset + 6 + keeps(ifd).length * 12 })), ...values];
}

/** Write the kept entries back in order and end the directory with no next link. */
function rewrite(tiff: Tiff, ifd: Ifd) {
  const entries = keeps(ifd);
  const table = Buffer.concat(entries.map(entry => tiff.bytes.subarray(entry.at, entry.at + 12)));
  put16(tiff, ifd.offset, entries.length);
  table.copy(tiff.bytes, ifd.offset + 2);
  put32(tiff, ifd.offset + 2 + table.length, 0);
}

/** Visit the gaps between sorted ranges, from the start of the buffer to its end. */
function gaps(length: number, ranges: Range[], visit: (gap: Range) => void) {
  let cursor = 0;
  for (const range of [...ranges].sort((a, b) => a.start - b.start)) {
    if (range.start > cursor) visit({ start: cursor, end: range.start });
    cursor = Math.max(cursor, range.end);
  }
  if (cursor < length) visit({ start: cursor, end: length });
}

function zeroOutside(bytes: Buffer, keep: Range[]) {
  gaps(bytes.length, keep, gap => { bytes.fill(0, gap.start, gap.end); });
}

function stray(bytes: Buffer, keep: Range[]) {
  let found = false;
  gaps(bytes.length, keep, gap => { found ||= bytes.subarray(gap.start, gap.end).some(byte => byte !== 0); });
  return found;
}
