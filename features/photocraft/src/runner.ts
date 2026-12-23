import { Refusal, type ModuleImage, type ModuleServices } from '@sanaa/contracts';
import { withShape } from '@sanaa/craft/catalog';
import { createCraftRunner } from '@sanaa/craft/job';
import { engineOutput } from '@sanaa/craft/output';
import { publication } from '@sanaa/craft/plan';
import type { PhotoJob } from '../contracts.js';
import { listingFor } from './catalog.js';
import { outputName, type Plan } from './plan.js';
import type { PhotoEngine } from './ports.js';

type Deps = { engine: PhotoEngine; services: ModuleServices; signal: AbortSignal; clock(): number };

export function createPhotoRunner(deps: Deps) {
  return createCraftRunner<Plan, ModuleImage, PhotoJob>({
    ...deps,
    messages: {
      label: 'PhotoCraft', busy: 'PhotoCraft is busy. Wait for an edit to finish.', missing: 'This PhotoCraft job was not found.',
      failed: 'PhotoCraft could not finish this edit.', report: 'Run a PhotoCraft edit',
    },
    queued: plan => ({
      id: plan.id, assetId: plan.assetId, operation: plan.operation, state: 'queued', progress: null,
      resultAssetIds: [], notices: [], message: null, errorId: null, updatedAt: 0, engineOutput: null,
    }),
    async edit({ plan, source: image, signal, staging, progress, commit }) {
      const status = await deps.engine.status(signal);
      if (!status.ready) throw new Refusal('unavailable', status.message);
      const output = staging.directory + '/result.' + plan.format;
      const shared = { source: { path: image.path, mime: image.mime }, output, format: plan.format, signal, progress };
      const texts = await run(deps.engine, plan, shared)
        .catch((error: unknown) => { throw withShape(error, listingFor(status.engine.version)); });
      commit();
      const item = publication({ plan, output, name: outputName(image.name, plan), distinct: true, engine: status.engine });
      const filed = await deps.services.library.publishMany({ outputs: [item], stripMetadata: plan.stripMetadata });
      return { ...filed, engineOutput: texts };
    },
  });
}

async function run(engine: PhotoEngine, plan: Plan, shared: Omit<Parameters<PhotoEngine['run']>[0], 'steps' | 'quality'>) {
  if (plan.mode === 'catalog') return engineOutput(plan.steps, (await engine.runAny({ ...shared, steps: plan.steps })).output);
  await engine.run({ ...shared, steps: plan.steps, quality: plan.quality });
  return null;
}
