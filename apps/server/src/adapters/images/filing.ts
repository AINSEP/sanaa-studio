import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import { maxMediaBytes } from '../media/files.js';
import { imageFormat, removeLocation } from './location.js';

export type FilingCopy = { path: string; dispose(): Promise<void> };
const unreadable = 'Sanaa could not open this edited image as a regular file, so it was not saved.';
const tooLarge = 'The file exceeds the 64 MiB local media limit.';
const unsupported = 'Sanaa can only remove location data from PNG, JPEG, WebP and GIF images, so this file was not saved.';

/**
 * The file to seal into the Library for an edited image. With `keepLocation` (the owner's setting, off by default) it
 * is the caller's file, unchanged. Otherwise the file is read, its location data removed, and the result written to a
 * new private file in `directory`; the caller's file is never changed. Anything that cannot be scrubbed is refused, so
 * an image is never filed with its location intact. `dispose` removes the private copy.
 */
export async function locationSafeCopy(required: { path: string; directory: string; keepLocation?: boolean }): Promise<FilingCopy> {
  const { path, directory, keepLocation = false } = required;
  if (keepLocation) return { path, dispose: async () => {} };
  const bytes = await readImage(path);
  const format = imageFormat(bytes);
  if (!format) throw new Refusal('invalid_input', unsupported);
  const scrubbed = removeLocation(bytes, format);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const copy = join(directory, randomUUID() + '.' + format);
  await writeFile(copy, scrubbed, { flag: 'wx', mode: 0o600 });
  return { path: copy, dispose: () => rm(copy, { force: true }) };
}

/**
 * The bytes of `path`, read through one handle so the file checked is the file read. A link, a missing file or anything
 * but a regular file is refused (opening without blocking, so a pipe cannot stall it), and at most one byte past the
 * size limit is read.
 */
async function readImage(path: string): Promise<Buffer> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((error: NodeJS.ErrnoException) => {
    if (['ENOENT', 'ELOOP', 'EISDIR', 'ENOTDIR', 'EMLINK'].includes(error.code ?? '')) throw new Refusal('invalid_input', unreadable);
    throw error;
  });
  try {
    const file = await handle.stat();
    if (!file.isFile()) throw new Refusal('invalid_input', unreadable);
    if (file.size > maxMediaBytes) throw new Refusal('invalid_input', tooLarge);
    const buffer = Buffer.alloc(Math.min(file.size, maxMediaBytes) + 1);
    let filled = 0;
    while (filled < buffer.length) {
      const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled);
      if (!bytesRead) break;
      filled += bytesRead;
    }
    if (filled > maxMediaBytes) throw new Refusal('invalid_input', tooLarge);
    return buffer.subarray(0, filled);
  } finally { await handle.close(); }
}
