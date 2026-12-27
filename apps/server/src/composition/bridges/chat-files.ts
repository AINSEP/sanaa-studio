import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import type { ChatFiles } from '@sanaa/chat';
import { label, maxImageBytes, Refusal, type ClaimedAttachment } from '@sanaa/contracts';
import sharp from 'sharp';
import type { createMediaFiles } from '../../adapters/media/files.js';
import { mimeType } from '../../adapters/media/signatures.js';
import type { mountLibrary } from '../slices/media-library.js';

export type ChatMedia = { files: Awaited<ReturnType<typeof createMediaFiles>>; library: ReturnType<typeof mountLibrary> };

/** Model APIs take these as images. Other files are read as text, or not at all. */
const pictures = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const pictureBytes = 3 * 1024 * 1024;
const textPage = 60_000;

/** `media` is read when a tool runs: the Library is mounted after the chat. */
export function chatFiles(media: () => ChatMedia): ChatFiles {
  return {
    async read(file, offset) {
      // Read whole, so a very large attachment is saved to the Library instead.
      if ((await stat(file.path)).size > maxImageBytes) throw new Refusal('unavailable', 'This file is too large to read here. Save it to the Library instead.');
      const bytes = await readFile(file.path);
      const mime = sniff(bytes, file.name);
      return mime && pictures.has(mime) ? picture(file, bytes, mime) : text(file, bytes, offset);
    },
    async save(file, folderId) {
      const { files, library } = media();
      const { uploadId } = await files.stage(createReadStream(file.path), { name: file.name, declaredBytes: file.size });
      try { return await library.service.import({ id: uploadId, uploadId, name: label.parse(file.name.slice(0, 160)), folderId }); }
      finally { await files.release(uploadId); }
    },
  };
}

function sniff(bytes: Buffer, name: string) {
  try { return mimeType(bytes, name); }
  catch (error) {
    if (error instanceof Refusal) return undefined;
    throw error;
  }
}

/** A large picture is scaled down to what model APIs accept. */
async function picture(file: ClaimedAttachment, bytes: Buffer, mime: string) {
  const large = bytes.length > pictureBytes;
  const data = large ? await sharp(bytes).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' }).jpeg().toBuffer() : bytes;
  return { content: [{ type: 'text', text: file.name }, { type: 'image', mimeType: large ? 'image/jpeg' : mime, data: data.toString('base64') }] };
}

function text(file: ClaimedAttachment, bytes: Buffer, offset: number) {
  const all = decode(bytes);
  if (all === undefined) throw new Refusal('unavailable', 'This file is neither an image nor text, so it cannot be read here.');
  const end = offset + textPage;
  return { name: file.name, text: all.slice(offset, end), ...(end < all.length ? { nextOffset: end } : {}) };
}

function decode(bytes: Buffer) {
  if (bytes.includes(0)) return undefined;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return undefined; }
}
