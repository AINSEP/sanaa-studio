import { Refusal } from '@sanaa/contracts';
import type { MediaLibraryPort } from '../../adapters/media/engine.js';
import type { createMediaFiles } from '../../adapters/media/files.js';
import type { mountLibrary } from '../slices/media-library.js';

export function libraryVideo(required: { library: ReturnType<typeof mountLibrary>; files: Awaited<ReturnType<typeof createMediaFiles>> }): MediaLibraryPort {
  const { service, repos } = required.library;
  return {
    async source(id) {
      const asset = await service.available(id);
      if (!asset.mime.startsWith('video/')) throw new Refusal('invalid_input', 'Select a video library asset.');
      return { id, path: service.locate(asset).path };
    },
    async updateProbe(id, probe) {
      // A separate patch statement avoids overwriting a rename or move while the job runs.
      await repos.patchProbe(id, probe);
    },
    async publish(input) {
      return service.derived({ id: input.id, name: input.request.operation + (input.request.operation === 'poster' ? '.png' : '.mp4'),
        ...await required.files.seal(input.path, input.probe),
        provenance: { sourceIds: input.sources, operation: 'video.' + input.request.operation, params: input.request },
      });
    },
  };
}
