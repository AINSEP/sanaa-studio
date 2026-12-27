import { constants } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { mediaKindOf, mediaByteLimit, mediaLimitMessage, Refusal, type Asset } from '@sanaa/contracts';
import { checkZipDocument, zipDocument } from './zip-documents.js';
import { mimeType, signatureBytes } from './signatures.js';

export function fileLimit(limit: number, mime?: Asset['mime']) {
  const message = mime?.startsWith('video/') ? mediaLimitMessage(limit) : 'The file exceeds the ' + limit / 1024 ** 2 + ' MiB local media limit.';
  return new Refusal('invalid_input', message);
}
/** A JSON document is parsed whole to check it. */
const maxJsonBytes = 160 * 1024 ** 2;

export function uploadByteLimit(mime: Asset['mime']): number {
  return mime === 'application/json' ? maxJsonBytes : mediaByteLimit(mediaKindOf(mime));
}

const unreadable = 'Sanaa could not open this file as a regular file, so it was not saved.';

export async function openMediaFile(path: string) {
  return open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((error: NodeJS.ErrnoException) => {
    if (['ENOENT', 'ELOOP', 'EISDIR', 'ENOTDIR', 'EMLINK', 'EACCES', 'EPERM'].includes(error.code ?? '')) throw new Refusal('invalid_input', unreadable);
    throw error;
  });
}

export async function inspectHandle(file: FileHandle, options: { name?: string; limit?: number; sidecar?: boolean; expectedJson?: boolean } = {}) {
  const stat = await file.stat();
  if (!stat.isFile()) throw new Refusal('invalid_input', unreadable);
  const bytes = stat.size;
  const header = await readHeader(file, bytes);
  const mime: Asset['mime'] = detectedMime(header, options);
  const kind = mediaKindOf(mime);
  const limit = options.limit ?? uploadByteLimit(mime);
  if (bytes > limit) throw fileLimit(limit, mime);
  if (zipDocument(mime, header)) await checkZipDocument(file, { bytes, mime });
  if (mime === 'application/json') await validateJson(file);
  return { mime, kind, bytes, header };
}

export async function inspectMedia(path: string, options: { expectedJson?: boolean } = {}) {
  const file = await openMediaFile(path);
  try { return await inspectHandle(file, { ...options, name: path }); }
  finally { await file.close(); }
}

async function readHeader(file: FileHandle, bytes: number) {
  const header = Buffer.alloc(Math.min(bytes, signatureBytes));
  let offset = 0;
  while (offset < header.length) {
    const { bytesRead } = await file.read(header, offset, header.length - offset, offset);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  return header.subarray(0, offset);
}

/** Called after the document byte limit is enforced, on the same no-follow handle. */
async function validateJson(file: FileHandle) {
  const text = await file.readFile({ encoding: 'utf8' });
  try { JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Refusal('invalid_input', 'Choose a document with valid JSON syntax.'); }
}

function detectedMime(header: Buffer, options: { name?: string; sidecar?: boolean; expectedJson?: boolean }): Asset['mime'] {
  if (options.sidecar) return 'application/x-subrip';
  if (options.expectedJson) return 'application/json';
  return mimeType(header, options.name);
}
