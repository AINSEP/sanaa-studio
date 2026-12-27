import { createWriteStream } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

/** New bytes, or a span of the source file that is copied through without being held. */
export type Piece = Buffer | { start: number; bytes: number };

/** Exactly `length` bytes from `position`, or a refusal to go on with a file that ends early. */
export async function readAt(file: FileHandle, { position, length }: { position: number; length: number }) {
  const buffer = Buffer.alloc(length);
  for (let filled = 0; filled < length;) {
    const { bytesRead } = await file.read(buffer, filled, length - filled, position + filled);
    if (!bytesRead) throw new Error('The file ends early.');
    filled += bytesRead;
  }
  return buffer;
}

/** Writes a new private file from pieces of `source`, holding one stream chunk at a time. */
export async function writePieces(output: string, source: FileHandle, pieces: readonly Piece[]) {
  await pipeline(async function* () {
    for (const piece of pieces) {
      if (Buffer.isBuffer(piece)) yield piece;
      else if (piece.bytes) yield* source.createReadStream({ start: piece.start, end: piece.start + piece.bytes - 1, autoClose: false });
    }
  }, createWriteStream(output, { flags: 'wx', mode: 0o600 }));
}
