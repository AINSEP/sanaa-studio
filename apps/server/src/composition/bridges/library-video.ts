import { randomUUID } from 'node:crypto';
import { outputName, projectName } from '@sanaa/craft/plan';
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
  const name = await videoName(required.library, input);
  const sidecar = input.sidecar ? [{
    ...record, id: randomUUID(), name: await captionName(required.library, name), ...await required.files.sealSidecar(input.sidecar),
    provenance: { sourceIds: input.sources, operation: 'project.caption.export', params: { renderId: input.id } },
  }] : [];
  const params = sidecar[0] ? { ...input.request, sidecarAssetId: sidecar[0].id } : input.request;
  // The output gets its own ID: a job ID chosen by the caller may already name a Library item.
  const output = {
    ...record, id: randomUUID(), name, ...file, provenance: { sourceIds: input.sources, operation: 'video.' + input.request.operation, params },
  };
  // One insert for both, so a failed save cannot leave captions behind without their video.
  // Sealed blobs are content-addressed and may be shared. Keep them for reuse on rollback.
  const publish = async () => { await required.library.repos.insertDerived([output, ...sidecar]); };
  if (input.stage) input.stage(publish);
  else await publish();
  return output;
}

type Library = Parameters<typeof libraryVideo>[0]['library'];

/** A name the caller gave, else the project's or the first source's name with the operation, as other modules name exports. */
async function videoName(library: Library, input: Parameters<MediaLibraryPort['publish']>[0]) {
  const { request, sources } = input;
  const extension = request.operation === 'poster' ? 'png' : 'mp4';
  const plan = request.operation === 'render' ? request.plan : undefined;
  const given = projectName(plan?.fileName, extension);
  if (given) return given;
  const title = plan ? titleName(plan.title, extension) : sources[0] && (await library.repos.assets.get(sources[0]))?.name;
  const name = title ? outputName({ source: title, suffix: request.operation, extension, fallback: request.operation }) :
    request.operation + '.' + extension;
  return library.repos.freeName(name);
}

/** The project's name as a file name; a project without one is named after the operation. */
function titleName(title: string | undefined, extension: string) {
  const trimmed = title?.trim();
  return trimmed ? trimmed + '.' + extension : undefined;
}

/** Captions share the video's name. */
function captionName(library: Library, video: string) {
  return library.repos.freeName(video.replace(/\.mp4$/i, '') + '.srt');
}
