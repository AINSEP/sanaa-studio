import { ContainerFault, MetadataFault, limits, startsWith } from './faults.js';
import { scrubTiff, tiffLeaks } from './tiff.js';

const marker = { soi: 0xd8, eoi: 0xd9, sos: 0xda, app0: 0xe0, app1: 0xe1, app2: 0xe2, app14: 0xee } as const;
const exifHeader = 'Exif\0\0';
/** Segments that only describe how to decode the image: SOFn, DHT, DAC, DQT, DNL, DRI, DHP and EXP. JPG (0xC8) is not. */
const decoding = (code: number) => (code >= 0xc0 && code <= 0xcf && code !== 0xc8) || (code >= 0xdb && code <= 0xdf);
/** Application segments kept by their signature: JFIF (not JFXX), the ICC profile and Adobe's colour transform. */
const signed: Readonly<Record<number, string>> = { [marker.app0]: 'JFIF\0', [marker.app2]: 'ICC_PROFILE\0', [marker.app14]: 'Adobe' };
/** A marker segment, or (`marker` -1) entropy-coded data after SOS. `body` is where the payload starts. */
type Piece = { marker: number; start: number; body: number; end: number };
type Kind = 'keep' | 'drop' | 'exif';

/**
 * Remove location from a JPEG without re-encoding. Only what decodes the image is kept (SOI, EOI, SOS and its entropy
 * data, SOFn, DHT, DAC, DQT, DNL, DRI, DHP, EXP), plus JFIF, the ICC profile, Adobe's colour segment and EXIF, which is
 * scrubbed in place (or dropped when `dropExif` is set or the block cannot be edited safely). Every other application
 * segment and every comment is dropped, and anything after the end-of-image marker is cut off. Throws `ContainerFault`
 * for a JPEG whose structure cannot be read.
 */
export function scrubJpeg(bytes: Buffer, dropExif: boolean): Buffer {
  return Buffer.concat(walk(bytes).flatMap(piece => output(bytes, piece, dropExif)));
}

/** What a JPEG holds beyond the allowlist; an unreadable JPEG counts as a leak. */
export function jpegLeaks(bytes: Buffer): string[] {
  let pieces: Piece[];
  try { pieces = walk(bytes); }
  catch (error) { return ['unreadable JPEG (' + (error as Error).message + ')']; }
  const found = pieces.flatMap(piece => pieceLeaks(bytes, piece));
  const end = pieces.at(-1)?.end ?? 0;
  return end === bytes.length ? found : [...found, 'data after the end of the image'];
}

function pieceLeaks(bytes: Buffer, piece: Piece) {
  const kind = classify(bytes, piece);
  if (kind === 'drop') return ['JPEG segment 0xff' + piece.marker.toString(16)];
  return kind === 'exif' ? tiffLeaks(bytes.subarray(piece.body + exifHeader.length, piece.end)) : [];
}

function output(bytes: Buffer, piece: Piece, dropExif: boolean): Buffer[] {
  const kind = classify(bytes, piece);
  if (kind === 'keep') return [bytes.subarray(piece.start, piece.end)];
  if (kind === 'drop' || dropExif) return [];
  try {
    return [bytes.subarray(piece.start, piece.body + exifHeader.length), scrubTiff(bytes.subarray(piece.body + exifHeader.length, piece.end))];
  } catch (error) {
    if (error instanceof MetadataFault) return [];
    throw error;
  }
}

function classify(bytes: Buffer, piece: Piece): Kind {
  const code = piece.marker;
  if (code === -1 || code === marker.soi || code === marker.eoi || code === marker.sos || decoding(code)) return 'keep';
  const payload = bytes.subarray(piece.body, piece.end);
  if (code === marker.app1) return startsWith(payload, 0, exifHeader) ? 'exif' : 'drop';
  const signature = signed[code];
  return signature && startsWith(payload, 0, signature) ? 'keep' : 'drop';
}

function fault(message: string): never { throw new ContainerFault(message); }

/** SOI, every marker segment and entropy-coded run up to and including EOI. Entropy data is scanned, never parsed. */
function walk(bytes: Buffer): Piece[] {
  if (bytes[0] !== 0xff || bytes[1] !== marker.soi) fault('no start-of-image marker');
  const pieces: Piece[] = [{ marker: marker.soi, start: 0, body: 2, end: 2 }];
  let scanning = false;
  for (let at = 2; ;) {
    const next = scanning ? nextMarker(bytes, at) : at;
    if (next > at) pieces.push({ marker: -1, start: at, body: at, end: next });
    const piece = readMarker(bytes, next);
    pieces.push(piece);
    if (pieces.length > limits.pieces) fault('too many segments');
    if (piece.marker === marker.eoi) return counted(bytes, pieces);
    scanning = piece.marker === marker.sos;
    at = piece.end;
  }
}

function counted(bytes: Buffer, pieces: Piece[]) {
  if (pieces.filter(piece => classify(bytes, piece) === 'exif').length > limits.exifBlocks) fault('too many EXIF blocks');
  return pieces;
}

/** The segment at `at`, after any 0xFF fill bytes. Outside a scan only EOI stands alone; RSTn and TEM are refused. */
function readMarker(bytes: Buffer, at: number): Piece {
  if (bytes[at] !== 0xff) fault('expected a marker at ' + at);
  let code = at + 1;
  while (bytes[code] === 0xff) code++;
  const value = bytes[code] ?? 0;
  if (value === marker.eoi) return { marker: value, start: at, body: code + 1, end: code + 1 };
  if (outOfPlace(value)) fault('bad marker at ' + at);
  const length = code + 3 > bytes.length ? 0 : bytes.readUInt16BE(code + 1);
  if (length < 2 || code + 1 + length > bytes.length) fault('truncated segment at ' + at);
  return { marker: value, start: at, body: code + 3, end: code + 1 + length };
}

/** Markers that may not start a segment: stuffing, TEM, a second SOI and the restart markers, which belong inside a scan. */
function outOfPlace(value: number) {
  return value === 0 || value === 0x01 || value === marker.soi || (value >= 0xd0 && value <= 0xd7);
}

/** The next marker after entropy-coded data: skips stuffed 0xFF00, fill bytes and restart markers. */
function nextMarker(bytes: Buffer, from: number) {
  for (let at = bytes.indexOf(0xff, from); at >= 0; at = bytes.indexOf(0xff, at + 1)) {
    let code = at + 1;
    while (bytes[code] === 0xff) code++;
    const value = bytes[code];
    if (value === undefined) break;
    if (value !== 0 && (value < 0xd0 || value > 0xd7)) return at;
    at = code;
  }
  return fault('no end-of-image marker');
}
