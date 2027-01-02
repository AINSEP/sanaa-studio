import type { FileHandle } from 'node:fs/promises';
import { hasGifSignature, hasPngSignature, hasWebpSignature } from '@jini-ai/core/primitives';
import { openMediaFile } from '../media/inspect.js';

type ImageFormat = 'png' | 'jpeg' | 'webp' | 'gif';
/** An image's format and stored pixel size, read from its header without decoding pixels. */
export type ImageHeader = { format: ImageFormat; width: number; height: number };

/** JPEG start-of-frame markers: baseline, progressive, lossless and arithmetic variants, never DHT, JPG or DAC. */
const frames = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
const maxSegments = 1024;

/** Read a PNG, JPEG, WebP or GIF header. Returns `undefined` for any other or truncated file. */
export async function readImageHeader(path: string): Promise<ImageHeader | undefined> {
  const file = await openMediaFile(path);
  try {
    const head = await readAt(file, 0, 32);
    return pngHeader(head) ?? webpHeader(head) ?? gifHeader(head) ?? await jpegHeader(file, head);
  } finally {
    await file.close();
  }
}

/**
 * The canvas size in a PSD file header: the `8BPS` signature, version 1, six zero bytes, 1 to 56 channels, height,
 * width and a depth of 1, 8, 16 or 32 bits.
 */
export async function readPsdSize(path: string): Promise<{ width: number; height: number } | undefined> {
  const file = await openMediaFile(path);
  try { return psdSize(await readAt(file, 0, 26)); }
  finally { await file.close(); }
}

function psdSize(head: Buffer) {
  if (head.length < 26 || head.toString('latin1', 0, 4) !== '8BPS' || head.readUInt16BE(4) !== 1 || head.readUIntBE(6, 6) !== 0) return undefined;
  const channels = head.readUInt16BE(12);
  const size = { width: head.readUInt32BE(18), height: head.readUInt32BE(14) };
  if (channels < 1 || channels > 56 || ![1, 8, 16, 32].includes(head.readUInt16BE(22))) return undefined;
  return size.width > 0 && size.height > 0 ? size : undefined;
}

function gifHeader(head: Buffer): ImageHeader | undefined {
  if (head.length < 13 || !hasGifSignature({ body: head })) return undefined;
  return sized('gif', head.readUInt16LE(6), head.readUInt16LE(8));
}

function pngHeader(head: Buffer): ImageHeader | undefined {
  if (head.length < 24 || !hasPngSignature({ body: head }) || head.toString('latin1', 12, 16) !== 'IHDR') return undefined;
  return sized('png', head.readUInt32BE(16), head.readUInt32BE(20));
}

function webpHeader(head: Buffer): ImageHeader | undefined {
  if (head.length < 30 || !hasWebpSignature({ body: head })) return undefined;
  const kind = head.toString('latin1', 12, 16);
  if (kind === 'VP8X') return sized('webp', head.readUIntLE(24, 3) + 1, head.readUIntLE(27, 3) + 1);
  if (kind === 'VP8L' && head[20] === 0x2f) {
    const bits = head.readUInt32LE(21);
    return sized('webp', (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  if (kind === 'VP8 ' && head.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
    return sized('webp', head.readUInt16LE(26) & 0x3fff, head.readUInt16LE(28) & 0x3fff);
  }
  return undefined;
}

/** Walk JPEG marker segments to the first start-of-frame, reading only segment headers. */
async function jpegHeader(file: FileHandle, head: Buffer): Promise<ImageHeader | undefined> {
  if (head.length < 4 || head[0] !== 0xff || head[1] !== 0xd8) return undefined;
  let position = 2;
  for (let count = 0; count < maxSegments; count += 1) {
    const step = jpegSegment(await readAt(file, position, 9));
    if (typeof step !== 'number') return step;
    position += step;
  }
  return undefined;
}

/** A frame's size; `undefined` where image data starts without one; or how many bytes to skip to the next marker. */
function jpegSegment(marker: Buffer): ImageHeader | undefined | number {
  if (marker.length < 4 || marker[0] !== 0xff) return undefined;
  const code = marker.readUInt8(1);
  if (code === 0xff) return 1;
  if (standalone(code)) return 2;
  if (code === 0xd9 || code === 0xda) return undefined;
  if (!frames.has(code)) return 2 + marker.readUInt16BE(2);
  return marker.length < 9 ? undefined : sized('jpeg', marker.readUInt16BE(7), marker.readUInt16BE(5));
}

function standalone(code: number) { return code === 0xd8 || code === 0x01 || (code >= 0xd0 && code <= 0xd7); }

function sized(format: ImageFormat, width: number, height: number): ImageHeader | undefined {
  return width > 0 && height > 0 ? { format, width, height } : undefined;
}

async function readAt(file: FileHandle, position: number, length: number) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}
