import { FFmpegFailure, Refusal, requireFound, type CaptionJobRequest, type Job, type JobRequest, type VideoJobList } from '@sanaa/contracts';
import type { MediaEngine, VideoDeps } from './ports.js';
import { checkRequest } from './request-check.js';

type Run = (input: Parameters<MediaEngine['run']>[1], options: { committing(): void }) => ReturnType<MediaEngine['run']>;
type Start = { id: string; request: Job['request']; prepare(): Promise<Run>; check?(): void };
type VideoPage = Parameters<VideoDeps['jobs']['list']>[0];
type Persist = (job: Job, patch: Partial<Job>) => Promise<Job>;
type Active = { run: Run; job: Job; abort: AbortController; progress: number | null; committing: boolean };
const terminal = (job: Job) => !['queued', 'running'].includes(job.state);
const cancelled = { state: 'cancelled', message: 'The job was cancelled.' } as const;

export function createRunner(deps: VideoDeps) {
  const active = new Map<string, Active>();
  const pending: Active[] = [];
  let worker: Promise<void> | undefined;
  let closed = false;
  /** A queued or running job's progress is held in memory until it finishes. */
  const live = (job: Job) => {
    const work = active.get(job.id);
    return work ? { ...work.job, progress: work.progress } : job;
  };
  const get = async (id: string) => {
    const work = active.get(id);
    return work ? live(work.job) : requireFound(await deps.jobs.get(id), 'Video job not found.');
  };
  const persist = async (job: Job, patch: Partial<Job>) => {
    const value = { ...job, ...patch, updatedAt: deps.clock() };
    if (!await deps.jobs.replace(value)) throw new Error('Missing video job');
    return value;
  };
  const drain = async () => {
    while (pending.length) {
      const work = pending.shift();
      if (work && active.has(work.job.id)) {
        try { await runJob(deps, work, persist); }
        finally { active.delete(work.job.id); }
      }
    }
  };
  const startWorker = () => {
    worker ??= drain().catch(error => { deps.report(error); }).finally(() => {
      worker = undefined;
      if (pending.length) startWorker();
    });
  };
  const queue = bindQueue({ deps, active, pending, get, persist, startWorker,
    isClosed: () => closed, close: () => { closed = true; }, wait: () => worker });
  return { ...queue, list: async (page: VideoPage): Promise<VideoJobList> => (await deps.jobs.list(page)).map(live) };
}

async function runJob(deps: VideoDeps, work: Active, persist: Persist) {
  const timing = { id: work.job.id, enqueuedAt: work.job.updatedAt, startedAt: deps.clock() };
  let result: Job;
  try {
    work.job = await persist(work.job, { state: 'running' });
    deps.recordJob?.({ ...timing, state: 'running' });
    result = await runAndSave(deps, work, persist);
  } catch (error) {
    result = await settleFailure(deps, work, { persist, error });
  }
  deps.recordJob?.({ ...timing, state: result.state, endedAt: result.updatedAt,
    code: result.state === 'failed' ? result.code ?? 'incident' : undefined });
}

/** Run the job, then save its success together with its output files when the store can do both at once. */
async function runAndSave(deps: VideoDeps, work: Active, persist: Persist) {
  let publication: (() => Promise<Job['result'] | void>) | undefined;
  const output = await work.run({
    stage: deps.transaction ? publish => { publication = publish; } : undefined,
    jobId: work.job.id, signal: work.abort.signal,
    progress: progress => { work.progress = Math.max(work.progress ?? 0, progress); },
  }, { committing: () => { work.committing = true; } });
  const complete = async () => {
    const published = await publication?.();
    return persist(work.job, { state: 'succeeded', progress: 1, result: published ?? output });
  };
  return publication && deps.transaction ? deps.transaction(complete) : complete();
}

/** A lost commit acknowledgement must never overwrite durable success. */
async function settleFailure(deps: VideoDeps, work: Active, { persist, error }: { persist: Persist; error: unknown }) {
  const saved = work.committing ? await deps.jobs.get(work.job.id) : undefined;
  return saved?.state === 'succeeded' ? saved : persist(work.job, work.abort.signal.aborted ? cancelled : fail(error, deps));
}

async function cancelQueued(deps: VideoDeps, job: Job, persist: Persist) {
  const result = await persist(job, cancelled);
  deps.recordJob?.({ id: job.id, state: 'cancelled', enqueuedAt: job.updatedAt, endedAt: result.updatedAt });
  return result;
}

function fail(error: unknown, deps: VideoDeps): Partial<Job> {
  if (error instanceof Refusal) return { state: 'failed', code: error.code, message: error.message,
    ...(error instanceof FFmpegFailure ? { errorId: deps.report(error) } : {}) };
  return { state: 'failed', errorId: deps.report(error), message: 'The video job failed. Check the source media and codec support and try again.' };
}

function bindQueue(required: {
  deps: VideoDeps; active: Map<string, Active>; pending: Active[];
  get(id: string): Promise<Job>; persist: Persist;
  startWorker(): void; isClosed(): boolean; close(): void; wait(): Promise<void> | undefined;
}) {
  const { deps, active, pending, get, persist, startWorker } = required;
  const cancel = async (id: string) => {
    const work = active.get(id);
    if (!work || work.committing) return get(id);
    work.abort.abort();
    const slot = pending.indexOf(work);
    if (slot < 0) return get(id);
    pending.splice(slot, 1);
    active.delete(id);
    return cancelQueued(deps, work.job, persist);
  };
  /** Jobs run one at a time and any number wait their turn. */
  const admit = async ({ id, request, prepare }: Start) => {
    if (required.isClosed()) throw new Refusal('busy', 'The video queue is shutting down.');
    const run = await prepare();
    const job = { id, request, state: 'queued', progress: null, result: null, message: null, updatedAt: deps.clock() } satisfies Job;
    if (!await deps.jobs.insert(job)) return sameRequest(await get(id), request);
    deps.recordJob?.({ id, state: 'queued', enqueuedAt: job.updatedAt });
    if (required.isClosed()) return cancelQueued(deps, job, persist);
    const work = { job, run, abort: new AbortController(), progress: null, committing: false };
    active.set(job.id, work);
    pending.push(work);
    startWorker();
    return job;
  };
  async function submit(input: Start) {
    const prior = await deps.jobs.get(input.id);
    if (prior) return sameRequest(await get(input.id), input.request);
    input.check?.();
    return admit(input);
  }
  return {
    get, cancel,
    start: (input: { id: string; request: JobRequest }) => submit(mediaStart(deps.media, input)),
    startCaption: (input: Start & { request: CaptionJobRequest }) => submit(input),
    async close() {
      required.close();
      for (const id of active.keys()) await cancel(id);
      await required.wait();
    },
  };
}

function mediaStart(media: MediaEngine, input: { id: string; request: JobRequest }): Start {
  return { ...input, check: () => checkRequest(input.request), prepare: () => prepareMedia(media, input.request) };
}

async function prepareMedia(media: MediaEngine, request: JobRequest): Promise<Run> {
  if (!(await media.status()).ready) throw new FFmpegFailure('unavailable', 'FFmpeg and ffprobe are required. Open Video setup to continue.');
  return (work, options) => media.run(request, work, options);
}

function sameRequest(job: Job, request: Job['request']) {
  if (JSON.stringify(job.request) !== JSON.stringify(request)) {
    throw new Refusal('conflict', 'This job ID was already used for a different edit.');
  }
  return job;
}

export async function reconcileJobs(deps: VideoDeps) {
  let after: string | undefined;
  for (;;) {
    const rows = await deps.jobs.list({ after });
    for (const job of rows.filter(job => !terminal(job))) {
      const endedAt = deps.clock();
      await deps.jobs.replace({ ...job, state: 'failed', message: 'The server stopped before the job finished. Start a new request.', updatedAt: endedAt });
      // Only the last transition survives a restart. A running job no longer carries its queue time.
      const timing = job.state === 'queued' ? { enqueuedAt: job.updatedAt } : { enqueuedAt: null, startedAt: job.updatedAt };
      deps.recordJob?.({ id: job.id, state: 'failed', ...timing, endedAt, code: 'interrupted' });
    }
    if (rows.length < 100) return;
    after = rows.at(-1)?.id;
  }
}
