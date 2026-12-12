import type { FileHandle } from 'node:fs/promises';
import { pptxMime, Refusal } from '@sanaa/contracts';
import { readOpenZip } from '../zip.js';

/** Recognize PowerPoint by its package members, without decompressing or extracting user files. */
export async function powerPointMime(file: FileHandle, bytes: number): Promise<typeof pptxMime> {
  try {
    const zip = await readOpenZip(file, bytes);
    try {
      const names = await entryNames(zip);
      if (names.has('[Content_Types].xml') && names.has('ppt/presentation.xml')) return pptxMime;
    } finally { zip.close(); }
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal('invalid_input', 'Choose a valid PowerPoint presentation.');
  }
  throw new Refusal('invalid_input', 'Choose a valid PowerPoint presentation or a supported Craft project.');
}

async function entryNames(zip: Awaited<ReturnType<typeof readOpenZip>>) {
  if (zip.entryCount > 20_000) throw new Error('Too many presentation members.');
  const names = new Set<string>();
  for await (const entry of zip.entries()) {
    if (names.has(entry.fileName) || entry.encrypted) throw new Error('Invalid presentation member.');
    names.add(entry.fileName);
  }
  return names;
}
