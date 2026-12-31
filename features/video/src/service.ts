import type { VideoDeps } from './ports.js';
import { createRunner } from './runner.js';

/** Everything the video tools and the host do with video: the job queue and the media engine's direct calls. */
export function createVideo(deps: VideoDeps) {
  return {
    ...createRunner(deps),
    status: (assetId?: string) => deps.media.status(assetId),
    install: (signal?: AbortSignal) => deps.media.install(signal),
    setOpenH264: (enabled: boolean) => deps.media.setOpenH264(enabled),
    silence: (assetId: string, signal?: AbortSignal) => deps.media.silence(assetId, signal),
  };
}
export type VideoService = ReturnType<typeof createVideo>;
