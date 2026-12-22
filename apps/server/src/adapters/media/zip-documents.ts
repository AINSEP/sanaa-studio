import type { FileHandle } from 'node:fs/promises';
import { pptxMime, Refusal, type Asset } from '@sanaa/contracts';
import { ArchiveReadFailure, readOpenZip } from '../zip.js';
import { zipSignature } from './signatures.js';

const requiredMembers = {
  [pptxMime]: ['[Content_Types].xml', 'ppt/presentation.xml'],
  'application/x-figma': ['canvas.fig'],
  'application/x-penpot': ['manifest.json'],
  'application/vnd.adobe.indesign-idml-package': ['mimetype', 'designmap.xml'],
} as const;
type ZipMime = keyof typeof requiredMembers;

export function zipDocument(mime: Asset['mime'], header: Buffer): mime is ZipMime {
  return zipSignature(header) && Object.hasOwn(requiredMembers, mime);
}

/** Verify the directory and required members without extracting user files. */
export async function checkZipDocument(file: FileHandle, input: { bytes: number; mime: ZipMime }): Promise<void> {
  const { bytes, mime } = input;
  try {
    const names = await entryNames(file, bytes);
    if (requiredMembers[mime].every(name => names.has(name))) return;
  } catch (error) {
    if (error instanceof ArchiveReadFailure && error.cause !== undefined) throw error.cause;
    if (!(error instanceof Error) || (error as NodeJS.ErrnoException).code) throw error;
  }
  const kind = mime === pptxMime ? 'PowerPoint presentation' : 'design document';
  throw new Refusal('invalid_input', 'Choose a valid ' + kind + '.');
}

async function entryNames(file: FileHandle, bytes: number): Promise<Set<string>> {
  const zip = await readOpenZip(file, bytes);
  try { return await archiveNames(zip); }
  finally { await zip.close(); }
}

async function archiveNames(zip: Awaited<ReturnType<typeof readOpenZip>>): Promise<Set<string>> {
  if (zip.entryCount > 20_000) throw new Error('Too many document archive members.');
  const names = new Set<string>();
  for await (const entry of zip.entries()) {
    if (names.has(entry.fileName) || entry.encrypted) throw new Error('Invalid document archive member.');
    names.add(entry.fileName);
  }
  return names;
}
