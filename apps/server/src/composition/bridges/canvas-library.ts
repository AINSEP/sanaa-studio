import { rasterMime } from '@sanaa/contracts';
import { stat } from 'node:fs/promises';
import type { ResolveText } from '@sanaa/canvas/engine';
import { Refusal } from '@sanaa/contracts';
import type { createMediaFiles } from '../../adapters/media/files.js';
import { createSharpRenderer } from '../../adapters/canvas/renderer.js';
import type { mountLibrary } from '../slices/media-library.js';

export function canvasLibrary(required: { root: string; library: ReturnType<typeof mountLibrary>; files: Awaited<ReturnType<typeof createMediaFiles>>; outline: ResolveText }) {
  const { service } = required.library;
  const file = async (id: string) => {
    const asset = await service.available(id);
    if (!rasterMime.safeParse(asset.mime).success) throw new Refusal('invalid_input', 'Choose a library image asset.');
    const ref = await service.locate(asset);
    if (!await fileExists(ref)) throw new Refusal('not_found', 'The library image file is missing. Relink it to an available image.');
    return ref;
  };
  return {
    renderer: createSharpRenderer({ root: required.root, file, outline: required.outline, derived: service.derived, seal: required.files.seal }),
    async imageAvailable(id: string) {
      try { await file(id); return true; }
      catch (error) { if (error instanceof Refusal) return false; throw error; }
    },
    requireImage: async (id: string) => { await file(id); },
  };
}

export async function fileExists(ref: { path: string; bytes: number }) {
  try {
    const entry = await stat(ref.path);
    return entry.isFile() && entry.size === ref.bytes;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}
