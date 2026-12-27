import { constants } from 'node:fs';
import { copyFile, lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { editorFileBytes, Refusal } from '@sanaa/contracts';

export function copySource(path: string, target: string) {
  return copyFile(path, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
}

/** Refuse links and non-files before format-specific validation reads anything the engine wrote. */
export async function checkOutputFile(input: { path: string; maxBytes: number; invalid: string; oversized: string }) {
  const file = await lstat(input.path);
  if (!file.isFile() || file.size === 0) throw new Error(input.invalid);
  if (file.size > input.maxBytes) throw new Refusal('invalid_input', input.oversized);
  if (file.nlink !== 1) throw new Error(input.invalid);
  return file;
}

/**
 * Replaces each folder, as given and as its real path, with its placeholder. Longer paths go first, so the job folder
 * inside the home folder becomes `<job>`, not `~/…`.
 */
export async function redactor(pairs: readonly (readonly [string, string])[]) {
  const forms = await Promise.all(pairs.map(async ([path, label]) => {
    const real = await realpath(path).catch(() => path);
    return [...new Set([path, real])].map(form => [form, label] as const);
  }));
  const ordered = forms.flat().filter(([form]) => form.length > 1).toSorted((a, b) => b[0].length - a[0].length);
  return (text: string) => ordered.reduce((value, [form, label]) => value.replaceAll(form, label), text);
}

/** How a module reads Library bytes for its editor and stages bytes for the Library. */
export const documentFiles = {
  async read(path: string): Promise<Uint8Array> {
    if ((await lstat(path)).size > editorFileBytes) throw new Refusal('invalid_input', 'This file is too large to open in an editor. The limit is 1 GiB.');
    return readFile(path);
  },
  write: (path: string, bytes: Uint8Array) => writeFile(path, bytes, { mode: 0o600 }),
};
