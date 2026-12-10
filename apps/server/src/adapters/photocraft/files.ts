import { constants } from 'node:fs';
import { copyFile, lstat } from 'node:fs/promises';
import { Refusal } from '@sanaa/contracts';
import { maxPixels, maxSide, type ExportFormat } from '@sanaa/photocraft/contracts';
import { readImageHeader, type ImageHeader } from './image-header.js';

/** A Library image the engine reads. */
export type Source = { path: string; mime: string };
export type Size = { width: number; height: number };

const outputBytes = 256 * 1024 * 1024;
/** The closed list of source types the engine reads, with the extension each staged copy gets. */
const sourceTypes: Readonly<Record<string, string>> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** The extension of a staged copy of a source with this MIME type; other types are refused. */
export function extension(mime: string) {
  const value = sourceTypes[mime];
  if (!value) throw new Refusal('invalid_input', 'PhotoCraft edits PNG, JPEG and WebP images only.');
  return value;
}

/** Copy the Library file (a clone where the file system supports it) and check its header before the engine sees it. */
export async function stageSource(source: Source, target: string) {
  await copyFile(source.path, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE);
  const header = await readImageHeader(target);
  if (!header || sourceTypes['image/' + header.format] !== extension(source.mime)) throw new Refusal('invalid_input', 'This image file does not match its type. Import it again.');
  if (header.width * header.height > maxPixels) throw new Refusal('invalid_input', 'This image is larger than 32 megapixels, which PhotoCraft edits do not support.');
}

/** The engine's output must be a regular, non-empty file in the requested format, within the size limits. */
export async function checkOutput(path: string, format: ExportFormat): Promise<Size> {
  const file = await lstat(path);
  if (!file.isFile() || file.size === 0) throw new Error('PhotoCraft did not write a regular image file.');
  if (file.size > outputBytes) throw new Refusal('invalid_input', 'The edited image is larger than 256 MB.');
  const header = await readImageHeader(path);
  if (header?.format !== format) throw new Error('PhotoCraft wrote ' + (header?.format ?? 'unknown') + ' bytes for a ' + format + ' export.');
  return withinLimits(header);
}

function withinLimits({ width, height }: ImageHeader): Size {
  if (width > maxSide || height > maxSide || width * height > maxPixels) {
    throw new Refusal('invalid_input', 'The edited image is larger than 8192 pixels a side or 32 megapixels.');
  }
  return { width, height };
}
