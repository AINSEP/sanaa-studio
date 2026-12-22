import { randomUUID } from 'node:crypto';
import { linkedMedia } from './linked-media.js';
import type { MediaLibraryPort } from '../../adapters/media/engine.js';
import type { createMediaFiles } from '../../adapters/media/files.js';
import type { mountLibrary } from '../slices/media-library.js';

export function libraryVideo(required: {
  library: ReturnType<typeof mountLibrary>; files: Awaited<ReturnType<typeof createMediaFiles>>; clock(): number;
}): MediaLibraryPort {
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
    publish: input => publishOutput(required, input),
  };
}

async function publishOutput(required: Parameters<typeof libraryVideo>[0], input: Parameters<MediaLibraryPort['publish']>[0]) {
  const seal = input.request.operation === 'render' ? required.files.sealRender : required.files.seal;
  const file = await seal(input.path, input.probe);
  const record = { createdAt: required.clock(), trashedAt: null, folderId: null };
  const sidecar = input.sidecar ? [{
    ...record, id: randomUUID(), name: 'captions.srt', ...await required.files.sealSidecar(input.sidecar),
    provenance: { sourceIds: input.sources, operation: 'project.caption.export', params: { renderId: input.id } },
  }] : [];
  const params = sidecar[0] ? { ...input.request, sidecarAssetId: sidecar[0].id } : input.request;
  // The output gets its own ID: a job ID chosen by the caller may already name a Library item.
  const output = {
    ...record, id: randomUUID(), name: input.request.operation + (input.request.operation === 'poster' ? '.png' : '.mp4'),
    ...file, provenance: { sourceIds: input.sources, operation: 'video.' + input.request.operation, params },
  };
  // One insert for both, so a failed save cannot leave captions behind without their video.
  await required.library.repos.insertDerived([output, ...sidecar]);
  return output;
}
