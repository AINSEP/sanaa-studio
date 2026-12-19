import type { LibraryService } from '@sanaa/media-library';
import type { ProjectDeps } from '@sanaa/project';
import { linkedMedia } from './linked-media.js';

export function projectLibrary(library: LibraryService): ProjectDeps['media'] {
  const media = linkedMedia(library);
  return {
    available: media.available,
    async requireAsset(id, kind) {
      const { asset } = await media.requireAsset(id, kind);
      return { name: asset.name, durationMs: asset.probe.durationMs };
    },
  };
}
