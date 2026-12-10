import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import { maxMediaBytes } from '../media/files.js';
import { imageFormat, removeLocation } from './location.js';

export type FilingCopy = { path: string; dispose(): Promise<void> };
const unsupported = 'Sanaa can only remove location data from PNG, JPEG and WebP images, so this file was not saved.';

/**
 * The file to seal into the Library for an edited image. With `keepLocation` (the owner's setting, off by default) it
 * is the caller's file, unchanged. Otherwise the file is read, its location data removed, and the result written to a
 * new private file in `directory`; the caller's file is never changed. Anything that cannot be scrubbed is refused, so
 * an image is never filed with its location intact. `dispose` removes the private copy.
 */
export async function locationSafeCopy(required: { path: string; directory: string; keepLocation?: boolean }): Promise<FilingCopy> {
  const { path, directory, keepLocation = false } = required;
  if (keepLocation) return { path, dispose: async () => {} };
  const file = await lstat(path);
  if (!file.isFile()) throw new Error('A module tried to file something other than a regular file.');
  if (file.size > maxMediaBytes) throw new Refusal('invalid_input', 'The file exceeds the 64 MiB local media limit.');
  const bytes = await readFile(path);
  const format = imageFormat(bytes);
  if (!format) throw new Refusal('invalid_input', unsupported);
  const scrubbed = removeLocation(bytes, format);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const copy = join(directory, randomUUID() + '.' + format);
  await writeFile(copy, scrubbed, { flag: 'wx', mode: 0o600 });
  return { path: copy, dispose: () => rm(copy, { force: true }) };
}
