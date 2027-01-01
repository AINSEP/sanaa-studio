import { editorFileBytes, psdMime, Refusal, type Asset } from '@sanaa/contracts';
import type { ExportFormat } from '@sanaa/photocraft/contracts';
import { checkOutputFile } from '../craft/files.js';
import { readImageHeader } from '../craft/image-header.js';

/** A Library image or PSD the engine reads. */
export type Source = { path: string; mime: string };
export type Size = { width: number; height: number };

/** The closed list of source types the engine reads, with the extension each staged copy gets. */
const sourceTypes = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', [psdMime]: 'psd' } as const satisfies Partial<Record<Asset['mime'], string>>;
const readable = (mime: string): mime is keyof typeof sourceTypes => Object.hasOwn(sourceTypes, mime);

/** The source with its checked type and the name its staged copy gets; other types are refused. */
export function photoSource({ path, mime }: Source) {
  if (!readable(mime)) throw new Refusal('invalid_input', 'PhotoCraft edits PNG, JPEG, WebP and PSD images only.');
  return { source: { path, mime }, name: 'source.' + sourceTypes[mime] };
}

/**
 * The engine's output must be a regular, non-empty file in the requested format that passes the shared Craft checks
 * (`validate`). Another format is an incident, not a refusal: PhotoCraft was told which one to write.
 */
export async function checkOutput(input: { path: string; format: ExportFormat; validate(output: { path: string; mime: Asset['mime'] }): Promise<void> }): Promise<Size> {
  const { path, format, validate } = input;
  await checkOutputFile({ path, maxBytes: editorFileBytes, invalid: 'PhotoCraft did not write a regular image file.',
    oversized: 'The edited image is larger than 1 GiB.' });
  const header = await readImageHeader(path);
  if (header?.format !== format) throw new Error('PhotoCraft wrote ' + (header?.format ?? 'unknown') + ' bytes for a ' + format + ' export.');
  await validate({ path, mime: `image/${format}` });
  return { width: header.width, height: header.height };
}
