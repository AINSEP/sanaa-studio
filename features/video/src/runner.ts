import { Refusal, requireFound, type CaptionJobRequest, type Job, type JobRequest, type VideoJobList } from '@sanaa/contracts';
import type { MediaEngine, VideoDeps } from './ports.js';
import { checkRequest } from './request-check.js';

type Run = (input: Parameters<MediaEngine['run']>[1], options: { committing(): void }) => ReturnType<MediaEngine['run']>;
type Start = { id: string; request: Job['request']; prepare(): Promise<Run>; check?(): void };
type VideoPage = Parameters<VideoDeps['jobs']['list']>[0];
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
    await deps.jobs.replace(value);
    return value;
  };
  const run = async (work: Active) => {
    const timing = { id: work.job.id, enqueuedAt: work.job.updatedAt, startedAt: deps.clock() };
    try {
      work.job = await persist(work.job, { state: 'running' });
      const result = await work.run({
        jobId: work.job.id, signal: work.abort.signal,
        progress: progress => { work.progress = Math.max(work.progress ?? 0, progress); },
      }, { committing: () => { work.committing = true; } });
      await persist(work.job, { state: 'succeeded', progress: 1, result });
    } catch (error) {
      if (work.abort.signal.aborted) await persist(work.job, cancelled);
      else await persist(work.job, fail(error, deps, timing));
    } finally {
      active.delete(work.job.id);
    }
  };
  const drain = async () => {
    while (pending.length) {
      const work = pending.shift();
      if (work && active.has(work.job.id)) await run(work);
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

function fail(error: unknown, deps: VideoDeps, work: { id: string; enqueuedAt: number; startedAt: number }): Partial<Job> {
  deps.failedJob?.({ ...work, code: error instanceof Refusal ? error.code : 'incident' });
  if (error instanceof Refusal) return { state: 'failed', code: error.code, message: error.message };
  return { state: 'failed', errorId: deps.report(error), message: 'The video job failed. Check the source media and codec support and try again.' };
}

function bindQueue(required: {
  deps: VideoDeps; active: Map<string, Active>; pending: Active[];
  get(id: string): Promise<Job>; persist(job: Job, patch: Partial<Job>): Promise<Job>;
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
    return persist(work.job, cancelled);
  };
  /** Jobs run one at a time and any number wait their turn. */
  const admit = async ({ id, request, prepare }: Start) => {
    if (required.isClosed()) throw new Refusal('busy', 'The video queue is shutting down.');
    const run = await prepare();
    const job = { id, request, state: 'queued', progress: null, result: null, message: null, updatedAt: deps.clock() } satisfies Job;
    if (!await deps.jobs.insert(job)) return sameRequest(await get(id), request);
    if (required.isClosed()) return persist(job, cancelled);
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
  if (!(await media.status()).ready) throw new Refusal('unavailable', 'FFmpeg and ffprobe are required. Open Video setup to continue.');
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
      await deps.jobs.replace({ ...job, state: 'failed', message: 'The server stopped before the job finished. Start a new request.', updatedAt: deps.clock() });
    }
    if (rows.length < 100) return;
    after = rows.at(-1)?.id;
  }
}
