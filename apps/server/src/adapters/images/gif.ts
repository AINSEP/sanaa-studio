import { ContainerFault, limits, startsWith } from './faults.js';

type Block = { end: number; keep: boolean; image?: true };
const bad = () => new ContainerFault('GIF');

export function gifHeader(bytes: Buffer): boolean {
  return startsWith(bytes, 0, 'GIF87a') || startsWith(bytes, 0, 'GIF89a');
}

/** Keep image data, colour tables, frame controls and the fixed animation loop extension. */
export function scrubGif(bytes: Buffer): Buffer {
  return Buffer.concat(gifChunks(bytes));
}

export function gifLeaks(bytes: Buffer): string[] {
  try { return gifChunks(bytes).reduce((size, part) => size + part.length, 0) === bytes.length ? [] : ['GIF metadata']; }
  catch { return ['Malformed GIF']; }
}

function gifChunks(bytes: Buffer): Buffer[] {
  if (!gifHeader(bytes) || bytes.length < 13) throw bad();
  let offset = 13 + tableBytes(bytes.readUInt8(10));
  const parts = [bytes.subarray(0, offset)];
  let frames = 0;
  for (let blocks = 0; offset < bytes.length && blocks < limits.pieces; blocks++) {
    if (bytes[offset] === 0x3b && frames) return [...parts, bytes.subarray(offset, offset + 1)];
    const block = gifBlock(bytes, offset);
    if (block.keep) parts.push(bytes.subarray(offset, block.end));
    if (block.image) frames++;
    offset = block.end;
  }
  throw bad();
}

function tableBytes(flags: number) {
  return flags & 0x80 ? 3 * (2 << (flags & 7)) : 0;
}

function gifBlock(bytes: Buffer, offset: number): Block {
  if (bytes[offset] === 0x2c) {
    const flags = bytes.readUInt8(offset + 9);
    return { end: subBlocks(bytes, offset + 11 + tableBytes(flags)), keep: true, image: true };
  }
  if (bytes[offset] !== 0x21) throw bad();
  const label = bytes[offset + 1];
  const start = offset + 2;
  const end = subBlocks(bytes, start);
  const frameControl = label === 0xf9 && end === start + 6 && bytes[start] === 4;
  const loopControl = label === 0xff && animationLoop(bytes, { start, end });
  return { end, keep: frameControl || loopControl };
}

function animationLoop(bytes: Buffer, { start, end }: { start: number; end: number }) {
  return end === start + 17 && bytes[start] === 11 && startsWith(bytes, start + 1, 'NETSCAPE2.0')
    && bytes[start + 12] === 3 && bytes[start + 13] === 1;
}

function subBlocks(bytes: Buffer, start: number) {
  for (let offset = start; offset < bytes.length;) {
    const length = bytes.readUInt8(offset);
    if (length === 0) return offset + 1;
    offset += length + 1;
  }
  throw bad();
}
