import { crc32 } from 'node:zlib';
import sharp from 'sharp';

/** Hand-built EXIF, JPEG, PNG and WebP files carrying location data, for the location-removal tests. */

export type Order = 'II' | 'MM';
type Value = { type: number; count: number; bytes?: Buffer; short?: number; long?: number; ifd?: number; offset?: number };
export type Ifd = { entries: [tag: number, value: Value][]; next?: number; nextIfd?: number };

export const marks = {
  latitude: [123456789, 1] as const,
  place: 'Montmartre',
  maker: 'SECRET-MAKER-NOTE',
  date: '2024:05:01 10:00:00',
  xmp: 'xmpmeta-with-exif:GPSLatitude',
  iptc: 'IPTC-CITY-Lyon',
  mpf: 'MPF-SECOND-IMAGE',
  trailer: 'AFTER-EOI-PAYLOAD',
};

const writer = (order: Order) => ({
  u16: (b: Buffer, at: number, v: number) => order === 'II' ? b.writeUInt16LE(v, at) : b.writeUInt16BE(v, at),
  u32: (b: Buffer, at: number, v: number) => order === 'II' ? b.writeUInt32LE(v, at) : b.writeUInt32BE(v, at),
});

export function rationals(order: Order, values: readonly (readonly [number, number])[]) {
  const out = Buffer.alloc(values.length * 8);
  values.forEach(([top, bottom], index) => { writer(order).u32(out, index * 8, top); writer(order).u32(out, index * 8 + 4, bottom); });
  return out;
}
const ascii = (text: string): Value => ({ type: 2, count: text.length + 1, bytes: Buffer.from(text + '\0', 'latin1') });
const undefinedBytes = (bytes: Buffer): Value => ({ type: 7, count: bytes.length, bytes });
const outOfLine = (value: Value) => value.bytes && value.bytes.length > 4 ? value.bytes.length : 0;

/** A TIFF stream: IFD tables in order, each followed by its out-of-line values. `ifd` values point at another table. */
export function tiff(order: Order, ifds: Ifd[]): Buffer {
  const offsets: number[] = [];
  let at = 8;
  for (const ifd of ifds) {
    offsets.push(at);
    at += 6 + 12 * ifd.entries.length + ifd.entries.reduce((total, [, value]) => total + outOfLine(value), 0);
  }
  const out = Buffer.alloc(at);
  const { u16, u32 } = writer(order);
  out.write(order, 0, 'latin1');
  u16(out, 2, 42);
  u32(out, 4, 8);
  ifds.forEach((ifd, index) => { writeIfd({ out, order, ifd, at: offsets[index]!, offsets }); });
  return out;
}

function writeIfd({ out, order, ifd, at, offsets }: { out: Buffer; order: Order; ifd: Ifd; at: number; offsets: number[] }) {
  const { u16, u32 } = writer(order);
  u16(out, at, ifd.entries.length);
  let data = at + 6 + 12 * ifd.entries.length;
  ifd.entries.forEach(([tag, value], index) => {
    const entry = at + 2 + 12 * index;
    u16(out, entry, tag);
    u16(out, entry + 2, value.type);
    u32(out, entry + 4, value.count);
    if (value.short !== undefined) u16(out, entry + 8, value.short);
    else if (value.long !== undefined || value.ifd !== undefined) u32(out, entry + 8, value.long ?? offsets[value.ifd!]!);
    else if (outOfLine(value)) { value.bytes!.copy(out, data); u32(out, entry + 8, value.offset ?? data); data += value.bytes!.length; }
    else value.bytes?.copy(out, entry + 8);
  });
  u32(out, at + 2 + 12 * ifd.entries.length, ifd.nextIfd === undefined ? ifd.next ?? 0 : offsets[ifd.nextIfd]!);
}

/** IFD0 with orientation 6, an Exif IFD (capture date, maker note) and a GPS IFD (latitude and a place name). */
export function locatedIfds(order: Order, options: { gpsOffset?: number; latitudeOffset?: number } = {}): Ifd[] {
  return [
    { entries: [[0x0112, { type: 3, count: 1, short: 6 }], [0x8769, { type: 4, count: 1, ifd: 1 }],
      [0x8825, { type: 4, count: 1, ...options.gpsOffset === undefined ? { ifd: 2 } : { long: options.gpsOffset } }]] },
    { entries: [[0x9003, ascii(marks.date)], [0x927c, undefinedBytes(Buffer.from(marks.maker + '!', 'latin1'))]] },
    { entries: [[0x0001, ascii('N')], [0x0002, { type: 5, count: 3, bytes: rationals(order, [marks.latitude, [2, 1], [3, 1]]), offset: options.latitudeOffset }],
      [0x001b, undefinedBytes(Buffer.from('ASCII\0\0\0' + marks.place, 'latin1'))]] },
  ];
}

export const located = (order: Order = 'II') => tiff(order, locatedIfds(order));

/** A located TIFF whose GPS latitude points into the capture date, which must stay. */
export function overlapping(order: Order = 'II') {
  const plain = located(order);
  return tiff(order, locatedIfds(order, { latitudeOffset: plain.indexOf(marks.date) }));
}

/**
 * A located TIFF with an IFD1 thumbnail, stored after the TIFF tables, that carries its own located EXIF. `strips`
 * describes it the way older cameras do, as JPEG-compressed strips rather than a JPEGInterchangeFormat pointer.
 */
export function withThumbnail(order: Order = 'II', strips = false) {
  const thumb = Buffer.concat([Buffer.from([0xff, 0xd8]), exifSegment(located(order)), Buffer.from([0xff, 0xd9])]);
  const build = (start: number) => {
    const ifds = locatedIfds(order);
    ifds[0]!.nextIfd = 3;
    ifds.push({ entries: strips
      ? [[0x0103, { type: 3, count: 1, short: 6 }], [0x0111, { type: 4, count: 1, long: start }], [0x0117, { type: 4, count: 1, long: thumb.length }]]
      : [[0x0201, { type: 4, count: 1, long: start }], [0x0202, { type: 4, count: 1, long: thumb.length }]] });
    return tiff(order, ifds);
  };
  return Buffer.concat([build(build(0).length), thumb]);
}

/** The located IFDs with one change to IFD0 or the Exif IFD, for the malformed and hidden-data cases. */
function variant(order: Order, change: (ifds: Ifd[]) => void) {
  const ifds = locatedIfds(order);
  change(ifds);
  return tiff(order, ifds);
}
export const tiffVariants = {
  /** The Exif pointer leads back to IFD0. */
  exifLoop: (order: Order = 'II') => variant(order, ifds => { ifds[0]!.entries[1] = [0x8769, { type: 4, count: 1, long: 8 }]; }),
  /** IFD0 names Orientation twice. */
  duplicate: (order: Order = 'II') => variant(order, ifds => { ifds[0]!.entries.splice(1, 0, [0x0112, { type: 3, count: 1, short: 1 }]); }),
  /** The Exif pointer leads into the TIFF header. */
  lowOffset: (order: Order = 'II') => variant(order, ifds => { ifds[0]!.entries[1] = [0x8769, { type: 4, count: 1, long: 4 }]; }),
  /** The capture date is stored on top of IFD0's own table. */
  valueOnTable: (order: Order = 'II') => variant(order, ifds => { ifds[1]!.entries[0] = [0x9003, { ...ascii(marks.date), offset: 8 }]; }),
  /** The GPS directory is chained as IFD1 instead of linked by its tag. */
  chainedGps: (order: Order = 'II') => variant(order, ifds => { ifds[0]!.entries.splice(2, 1); ifds[0]!.nextIfd = 2; }),
  /** The place name sits in slack space after the tables, referenced by nothing. */
  slack: (order: Order = 'II') => Buffer.concat([located(order), Buffer.from('slack:' + marks.place, 'latin1')]),
  /** IFD0 carries GeoTIFF, DNG private data, a description and a camera serial number, all of which must go. */
  extraTags: (order: Order = 'II') => variant(order, ifds => {
    ifds[0]!.entries.push([0x010e, ascii('At ' + marks.place)], [0x8482, undefinedBytes(Buffer.from('geo:' + marks.place, 'latin1'))],
      [0xc634, undefinedBytes(Buffer.from('dng:' + marks.place, 'latin1'))]);
    ifds[1]!.entries.push([0xa431, ascii('serial-' + marks.place)]);
  }),
};

/** A located TIFF whose IFD0 links back to itself. */
export function looping(order: Order = 'II') {
  const ifds = locatedIfds(order);
  ifds[0]!.next = 8;
  return tiff(order, ifds);
}

export const latitudeBytes = (order: Order) => rationals(order, [marks.latitude]);

export const segment = (code: number, payload: Buffer) => {
  const head = Buffer.from([0xff, code, 0, 0]);
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
};
export const exifSegment = (tiffBytes: Buffer) => segment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiffBytes]));

/** A JPEG with an sRGB ICC profile, EXIF, XMP, ExtendedXMP, IPTC, an MPF block and data after the end-of-image marker. */
export async function locatedJpeg(tiffBytes: Buffer = located()) {
  const base = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#3366aa' } }).withIccProfile('srgb').jpeg().toBuffer();
  const extra = [
    exifSegment(tiffBytes),
    segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:' + marks.xmp + '/>', 'latin1')),
    segment(0xe1, Buffer.from('http://ns.adobe.com/xmp/extension/\0' + marks.xmp, 'latin1')),
    segment(0xed, Buffer.from('Photoshop 3.0\0' + marks.iptc, 'latin1')),
    segment(0xe2, Buffer.from('MPF\0' + marks.mpf, 'latin1')),
  ];
  return Buffer.concat([base.subarray(0, 2), ...extra, base.subarray(2), Buffer.from(marks.trailer, 'latin1')]);
}

export function pngChunk(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** A PNG with eXIf, an XMP iTXt chunk, a raw EXIF text profile, a GPS text chunk and an ordinary comment that stays. */
export async function locatedPng(tiffBytes: Buffer = located()) {
  const base = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#aa6633' } }).png().toBuffer();
  const extra = [
    pngChunk('eXIf', tiffBytes),
    pngChunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<x:' + marks.xmp + '/>', 'latin1')),
    pngChunk('tEXt', Buffer.from('Raw profile type exif\0' + marks.place, 'latin1')),
    pngChunk('tEXt', Buffer.from('GPSPosition\0' + marks.place, 'latin1')),
    pngChunk('tEXt', Buffer.from('Comment\0kept comment', 'latin1')),
  ];
  return Buffer.concat([base.subarray(0, 33), ...extra, base.subarray(33)]);
}

/** Every PNG chunk with its CRC check, up to IEND. */
export function pngChunks(bytes: Buffer) {
  const chunks: { type: string; data: Buffer; crcOk: boolean }[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    chunks.push({ type, data, crcOk: crc32(bytes.subarray(at + 4, at + 8 + length)) === bytes.readUInt32BE(at + 8 + length) });
    at += 12 + length;
  }
  return chunks;
}

export function riffChunk(type: string, data: Buffer) {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
}

/** An extended WebP (VP8X with the EXIF and XMP flags) holding an odd-sized EXIF chunk and an XMP chunk. */
export async function locatedWebp(tiffBytes: Buffer = located()) {
  const base = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#33aa66' } }).webp().toBuffer();
  const vp8x = Buffer.alloc(10);
  vp8x[0] = 0x08 | 0x04;
  vp8x.writeUIntLE(7, 4, 3);
  vp8x.writeUIntLE(5, 7, 3);
  const odd = tiffBytes.length % 2 ? tiffBytes : Buffer.concat([tiffBytes, Buffer.from([0])]);
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), riffChunk('VP8X', vp8x), base.subarray(12), riffChunk('EXIF', odd),
    riffChunk('XMP ', Buffer.from('<x:' + marks.xmp + '/>', 'latin1'))]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** The chunk types of a WebP file, its VP8X flags and whether the RIFF size matches. */
export function webpLayout(bytes: Buffer) {
  const types: string[] = [];
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4);
    types.push(bytes.toString('latin1', at, at + 4));
    at += 8 + size + (size % 2);
  }
  return { types, flags: bytes[20] ?? 0, sizeOk: bytes.readUInt32LE(4) + 8 === bytes.length };
}

/** A RIFF WebP file around the given chunks. */
export function riffWebp(chunks: Buffer[]) {
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...chunks]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

/** A VP8X payload with the given flags and the 8x6 canvas the test images use. */
export function vp8x(flags: number) {
  const payload = Buffer.alloc(10);
  payload[0] = flags;
  payload.writeUIntLE(7, 4, 3);
  payload.writeUIntLE(5, 7, 3);
  return payload;
}

/** The chunks after the RIFF header of a WebP file, each with its header and pad byte. */
export function webpChunks(bytes: Buffer) {
  const chunks: Buffer[] = [];
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4);
    chunks.push(bytes.subarray(at, at + 8 + size + (size % 2)));
    at += 8 + size + (size % 2);
  }
  return chunks;
}

/** An animated WebP whose one frame also holds `extra` chunks next to its image data. */
export async function animatedWebp(extra: Buffer[]) {
  const still = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#33aa66' } }).webp().toBuffer();
  const header = Buffer.alloc(16);
  header.writeUIntLE(7, 6, 3);
  header.writeUIntLE(5, 9, 3);
  header.writeUIntLE(100, 12, 3);
  const anim = Buffer.alloc(6);
  anim.writeUInt16LE(0, 4);
  return riffWebp([riffChunk('VP8X', vp8x(0x02)), riffChunk('ANIM', anim), riffChunk('ANMF', Buffer.concat([header, ...webpChunks(still), ...extra]))]);
}
