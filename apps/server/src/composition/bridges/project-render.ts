import { randomUUID } from 'node:crypto';
import { assertRenderable, renderPlan, type ProjectRender } from '@sanaa/project';
import type { createNativeMedia } from '../../adapters/media/engine.js';
import type { mountVideo } from '../slices/video.js';

export function projectRender(video: Awaited<ReturnType<typeof mountVideo>>, preflight: ReturnType<typeof createNativeMedia>['preflight']): ProjectRender {
  return {
    async start(input) {
      const plan = renderPlan(input);
      const durations = await preflight(plan);
      assertRenderable(input.project.document, durations);
      const job = await video.service.start({ id: input.jobId ?? randomUUID(), request: { operation: 'render', plan } });
      return { jobId: job.id };
    },
  };
}
