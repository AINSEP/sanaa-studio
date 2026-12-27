import { open } from 'node:fs/promises';
import { psdMime, Refusal, editorFileBytes } from '@sanaa/contracts';
import { maxPixels, maxSide, type ExportFormat } from '@sanaa/photocraft/contracts';
import { checkOutputFile, copySource } from '../craft/files.js';
import { readImageHeader, type ImageHeader } from '../craft/image-header.js';

/** A Library image or PSD the engine reads. */
export type Source = { path: string; mime: string };
export type Size = { width: number; height: number };

/** The result is read whole and shown in the editor. */
const outputBytes = editorFileBytes;
/** The closed list of source types the engine reads, with the extension each staged copy gets. */
const sourceTypes: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', [psdMime]: 'psd' };

/** The extension of a staged copy of a source with this MIME type; other types are refused. */
export function extension(mime: string) {
  const value = sourceTypes[mime];
  if (!value) throw new Refusal('invalid_input', 'PhotoCraft edits PNG, JPEG, WebP and PSD images only.');
  return value;
}

/** Copy the Library file (a clone where the file system supports it) and check its header before the engine sees it. */
export async function stageSource(source: Source, target: string) {
  await copySource(source.path, target);
  const size = source.mime === psdMime ? await readPsdSize(target) : await readSizeOfType(target, source.mime);
  if (!size) throw new Refusal('invalid_input', 'This image file does not match its type. Import it again.');
  if (size.width * size.height > maxPixels) throw new Refusal('invalid_input', 'This image is larger than 268 megapixels, which PhotoCraft edits do not support.');
}

/** The size in an image header of the same type as `mime`. */
async function readSizeOfType(path: string, mime: string): Promise<Size | undefined> {
  const header = await readImageHeader(path);
  return header && sourceTypes['image/' + header.format] === extension(mime) ? header : undefined;
}

/**
 * The canvas size in a PSD file header: the `8BPS` signature, version 1, six zero bytes, 1 to 56 channels, height,
 * width and a depth of 1, 8, 16 or 32 bits.
 */
async function readPsdSize(path: string): Promise<Size | undefined> {
  const head = Buffer.alloc(26);
  const file = await open(path, 'r');
  try { if ((await file.read(head, 0, head.length, 0)).bytesRead < head.length) return undefined; }
  finally { await file.close(); }
  if (head.toString('latin1', 0, 4) !== '8BPS' || head.readUInt16BE(4) !== 1 || head.readUIntBE(6, 6) !== 0) return undefined;
  const channels = head.readUInt16BE(12);
  const size = { width: head.readUInt32BE(18), height: head.readUInt32BE(14) };
  if (channels < 1 || channels > 56 || ![1, 8, 16, 32].includes(head.readUInt16BE(22))) return undefined;
  return size.width > 0 && size.height > 0 ? size : undefined;
}

/** The engine's output must be a regular, non-empty file in the requested format, within the size limits. */
export async function checkOutput(path: string, format: ExportFormat): Promise<Size> {
  await checkOutputFile({ path, maxBytes: outputBytes, invalid: 'PhotoCraft did not write a regular image file.',
    oversized: 'The edited image is larger than 1 GiB.' });
  const header = await readImageHeader(path);
  if (header?.format !== format) throw new Error('PhotoCraft wrote ' + (header?.format ?? 'unknown') + ' bytes for a ' + format + ' export.');
  return withinLimits(header);
}

function withinLimits({ width, height }: ImageHeader): Size {
  if (width > maxSide || height > maxSide || width * height > maxPixels) {
    throw new Refusal('invalid_input', 'The edited image is larger than 16384 pixels a side or 268 megapixels.');
  }
  return { width, height };
}
