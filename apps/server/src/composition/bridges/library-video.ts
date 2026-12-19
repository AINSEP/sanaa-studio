import { randomUUID } from 'node:crypto';
import { linkedMedia } from './linked-media.js';
import type { MediaLibraryPort } from '../../adapters/media/engine.js';
import type { createMediaFiles } from '../../adapters/media/files.js';
import type { mountLibrary } from '../slices/media-library.js';

export function libraryVideo(required: { library: ReturnType<typeof mountLibrary>; files: Awaited<ReturnType<typeof createMediaFiles>> }): MediaLibraryPort {
  const { service, repos } = required.library;
  const media = linkedMedia(service);
  return {
    async source(id, kind = 'video') {
      const { asset, file } = await media.requireAsset(id, kind);
      return { id, path: file.path, mime: asset.mime };
    },
    async updateProbe(id, probe) {
      // A separate patch statement avoids overwriting a rename or move while the job runs.
      await repos.patchProbe(id, probe);
    },
    async publish(input) {
      const seal = input.request.operation === 'render' ? required.files.sealRender : required.files.seal;
      const file = await seal(input.path, input.probe);
      const sidecar = input.sidecar && await service.derived({
        id: randomUUID(), name: 'captions.srt', ...await required.files.sealSidecar(input.sidecar),
        provenance: { sourceIds: input.sources, operation: 'project.caption.export', params: { renderId: input.id } },
      });
      const params = sidecar ? { ...input.request, sidecarAssetId: sidecar.id } : input.request;
      return service.derived({ id: input.id, name: input.request.operation + (input.request.operation === 'poster' ? '.png' : '.mp4'),
        ...file,
        provenance: { sourceIds: input.sources, operation: 'video.' + input.request.operation, params },
      });
    },
  };
}
