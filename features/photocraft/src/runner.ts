import { json, Refusal, type ModuleImage, type ModuleServices, type ModuleStaging } from '@sanaa/contracts';
import { finalStates, type PhotoJob } from '../contracts.js';
import { outputName, type Plan } from './plan.js';
import type { PhotoEngine } from './ports.js';

type Work = { job: PhotoJob; plan: Plan; image: ModuleImage; abort: AbortController; committing: boolean };
type Deps = { engine: PhotoEngine; services: ModuleServices; signal: AbortSignal; clock(): number };

/** At most this many jobs wait or run at once, and this many finished jobs stay readable. */
const maxActive = 8;
const keepFinished = 64;
const cancelled = { state: 'cancelled', message: 'The edit was cancelled.' } as const;

/**
 * Runs PhotoCraft edits one at a time, outside the dispatcher's write lane. A job reads its source from the Library,
 * has the engine write into private staging, then publishes a new asset; staging is removed whatever happens. When
 * the module is uninstalled, every job is aborted and `dispose` waits for the running one to clean up. Jobs live in
 * memory: after a restart a retried job ID runs again and the Library returns the asset it already created.
 */
export function createPhotoRunner(deps: Deps) {
  const { jobs, set, get } = jobStore(deps.clock);
  const active = new Map<string, Work>();
  const pending: Work[] = [];
  let worker: Promise<void> | undefined;
  const run = async () => {
    for (let work = pending.shift(); work; work = pending.shift()) {
      await execute({ deps, work, set });
      active.delete(work.job.id);
    }
    worker = undefined;
  };
  const stopAll = () => { for (const work of active.values()) work.abort.abort(); };
  deps.signal.addEventListener('abort', stopAll, { once: true });
  return {
    get,
    /** Queue a validated edit. Repeating a job ID with the same edit returns the existing job. */
    start(plan: Plan, image: ModuleImage): PhotoJob {
      const prior = jobs.get(plan.id);
      if (prior) return same(prior, plan);
      if (deps.signal.aborted) throw new Refusal('unavailable', 'This module was removed. Add it again from Modules.');
      if (active.size >= maxActive) throw new Refusal('busy', 'PhotoCraft is busy. Wait for an edit to finish.');
      const job = set(queued(plan), {});
      const work: Work = { job, plan, image, abort: new AbortController(), committing: false };
      active.set(job.id, work);
      pending.push(work);
      worker ??= run();
      return job;
    },
    /** Cancel a queued or running edit. An edit that is already saving its result finishes. */
    cancel(id: string): PhotoJob {
      const work = active.get(id);
      if (!work || work.committing) return get(id);
      work.abort.abort();
      const slot = pending.indexOf(work);
      if (slot < 0) return get(id);
      pending.splice(slot, 1);
      active.delete(id);
      return set(work.job, cancelled);
    },
    /** Abort everything and wait for the running job to clean up its staging. */
    async dispose() {
      stopAll();
      for (const work of pending.splice(0)) { active.delete(work.job.id); set(work.job, cancelled); }
      await worker;
    },
  };
}

/** Job records by ID; finishing a job prunes the oldest finished ones. */
function jobStore(clock: () => number) {
  const jobs = new Map<string, PhotoJob>();
  const set = (job: PhotoJob, patch: Partial<PhotoJob>) => {
    const next = { ...job, ...patch, updatedAt: clock() };
    jobs.set(next.id, next);
    if (finalStates.includes(next.state)) prune(jobs);
    return next;
  };
  const get = (id: string) => {
    const job = jobs.get(id);
    if (!job) throw new Refusal('not_found', 'This PhotoCraft job was not found.');
    return job;
  };
  return { jobs, set, get };
}

function queued(plan: Plan): PhotoJob {
  return {
    id: plan.id, assetId: plan.assetId, operation: plan.operation, state: 'queued', progress: null,
    resultAssetId: null, message: null, errorId: null, updatedAt: 0,
  };
}

function same(prior: PhotoJob, plan: Plan) {
  if (prior.assetId !== plan.assetId || prior.operation !== plan.operation) throw new Refusal('conflict', 'This job ID was already used for a different edit.');
  return prior;
}

/** Keep every unfinished job and the most recent finished ones. */
function prune(jobs: Map<string, PhotoJob>) {
  const finished = [...jobs.values()].filter(job => finalStates.includes(job.state));
  for (const job of finished.slice(0, Math.max(0, finished.length - keepFinished))) jobs.delete(job.id);
}

type Step = { deps: Deps; work: Work; set(job: PhotoJob, patch: Partial<PhotoJob>): PhotoJob };

async function execute({ deps, work, set }: Step) {
  if (work.abort.signal.aborted) { set(work.job, cancelled); return; }
  let job = set(work.job, { state: 'running' });
  let staging: ModuleStaging | undefined;
  let outcome: Partial<PhotoJob>;
  try {
    staging = await deps.services.staging();
    const resultAssetId = await edit({ deps, work, staging, progress: value => { job = set(job, { progress: clamp(value) }); } });
    outcome = { state: 'succeeded', progress: 1, resultAssetId, message: null };
  } catch (error) {
    outcome = failure({ deps, work, error });
  }
  // Staging goes before the final state is published, so a finished job never leaves files behind for its watchers.
  await staging?.dispose().catch((error: unknown) => { deps.services.report(error, 'Remove PhotoCraft job staging'); });
  set(job, outcome);
}

async function edit({ deps, work, staging, progress }: { deps: Deps; work: Work; staging: ModuleStaging; progress(value: number): void }) {
  const { engine, services } = deps;
  const { plan, image, abort } = work;
  const status = await engine.status(abort.signal);
  if (!status.ready) throw new Refusal('unavailable', status.message);
  const output = staging.directory + '/result.' + plan.format;
  const shared = { source: { path: image.path, mime: image.mime }, output, format: plan.format, signal: abort.signal, progress };
  if (plan.mode === 'typed') await engine.run({ ...shared, steps: plan.steps, quality: plan.quality });
  else await runCatalog(engine, { ...shared, steps: plan.steps, version: plan.version }, status.engine.version);
  abort.signal.throwIfAborted();
  work.committing = true;
  // Provenance names the source, the operation, the normalized request and steps, and the engine that ran them.
  const params = json.parse({ request: plan.request, steps: plan.steps, format: plan.format, ...plan.quality ? { quality: plan.quality } : {}, engine: status.engine });
  const asset = await services.library.publish({ id: plan.id, name: outputName(image.name, plan), path: output, provenance: { sourceIds: [plan.assetId], operation: plan.operation, params } });
  return asset.id;
}

/** Catalog steps were checked against one engine version's catalog; a different engine must not run them. */
function runCatalog(engine: PhotoEngine, request: Parameters<PhotoEngine['runAny']>[0], running: string) {
  if (running !== request.version) {
    throw new Refusal('unavailable', 'PhotoCraft changed to ' + running + ' after this edit was checked against ' + request.version + '. Send it again.');
  }
  return engine.runAny(request);
}

function failure({ deps, work, error }: { deps: Deps; work: Work; error: unknown }): Partial<PhotoJob> {
  if (work.abort.signal.aborted) return cancelled;
  if (error instanceof Refusal) return { state: 'failed', message: error.message };
  return { state: 'failed', message: 'PhotoCraft could not finish this edit.', errorId: deps.services.report(error, 'Run a PhotoCraft edit') };
}

function clamp(value: number) { return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0)); }
