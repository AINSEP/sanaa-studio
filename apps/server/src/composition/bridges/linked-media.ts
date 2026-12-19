import { stat } from 'node:fs/promises';
import { mediaKindOf, rasterMime, Refusal, type Asset } from '@sanaa/contracts';
import type { LibraryService } from '@sanaa/media-library';

type Kind = 'image' | 'video' | 'audio';

function compatible(asset: Asset, kind: Kind) {
  if (kind === 'image') return rasterMime.safeParse(asset.mime).success;
  const actual = mediaKindOf(asset.mime);
  // Video sources can also supply the Audio track. Render preflight probes the stream again.
  return actual === kind || (kind === 'audio' && actual === 'video' && (!asset.probe.videoCodec || !!asset.probe.audioCodec));
}

export function linkedMedia(service: LibraryService) {
  async function requireAsset(id: string, kind: Kind) {
    const asset = await service.available(id);
    if (!compatible(asset, kind)) throw new Refusal('invalid_input', 'Choose a compatible Library ' + kind + ' asset.');
    const file = service.locate(asset);
    if (!await fileExists(file)) throw new Refusal('not_found', 'The Library file is missing. Relink it to an available asset.');
    return { asset, file };
  }
  return {
    requireAsset,
    async available(id: string, kind: Kind) {
      try { await requireAsset(id, kind); return true; }
      catch (error) { if (error instanceof Refusal) return false; throw error; }
    },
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
