import { Refusal, requireFound, type Job, type JobRequest, type VideoJobList } from '@sanaa/contracts';
import type { VideoDeps } from './ports.js';
import { checkRequest } from './request-check.js';

type Active = { job: Job; abort: AbortController; progress: number | null; committing: boolean };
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
  const list = async (page: Parameters<VideoDeps['jobs']['list']>[0]): Promise<VideoJobList> => (await deps.jobs.list(page)).map(live);
  const persist = async (job: Job, patch: Partial<Job>) => {
    const value = { ...job, ...patch, updatedAt: deps.clock() };
    await deps.jobs.replace(value);
    return value;
  };
  const run = async (work: Active) => {
    try {
      work.job = await persist(work.job, { state: 'running' });
      const result = await deps.media.run(work.job.request, {
        jobId: work.job.id, signal: work.abort.signal,
        progress: progress => { work.progress = Math.max(work.progress ?? 0, progress); },
      }, { committing: () => { work.committing = true; } });
      await persist(work.job, { state: 'succeeded', progress: 1, result });
    } catch (error) {
      if (work.abort.signal.aborted) await persist(work.job, cancelled);
      else await persist(work.job, fail(error, deps.report));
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
  return { ...queue, list };
}

function fail(error: unknown, report: VideoDeps['report']): Partial<Job> {
  if (error instanceof Refusal) return { state: 'failed', code: error.code, message: error.message };
  return { state: 'failed', errorId: report(error), message: 'The video job failed. Check the source media and codec support and try again.' };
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
  let reserved = 0;
  /** A slot is held across the awaits, so simultaneous starts cannot pass the cap or outlive a shutdown. */
  const admit = async (input: { id: string; request: JobRequest }) => {
    if (required.isClosed() || active.size + reserved >= 8) throw new Refusal('busy', 'The video queue is full or shutting down.');
    reserved += 1;
    try {
      if (!(await deps.media.status()).ready) throw new Refusal('unavailable', 'FFmpeg and ffprobe are required. Open Video setup to continue.');
      const job = { ...input, state: 'queued', progress: null, result: null, message: null, updatedAt: deps.clock() } satisfies Job;
      if (!await deps.jobs.insert(job)) return get(job.id);
      if (required.isClosed()) return persist(job, cancelled);
      const work = { job, abort: new AbortController(), progress: null, committing: false };
      active.set(job.id, work);
      pending.push(work);
      startWorker();
      return job;
    } finally { reserved -= 1; }
  };
  return {
    get, cancel,
    async start(input: { id: string; request: JobRequest }) {
      const prior = await deps.jobs.get(input.id);
      if (prior) {
        if (JSON.stringify(prior.request) !== JSON.stringify(input.request)) throw new Refusal('conflict', 'This job ID was already used for a different edit.');
        return get(prior.id);
      }
      checkRequest(input.request);
      return admit(input);
    },
    async close() {
      required.close();
      for (const id of active.keys()) await cancel(id);
      await required.wait();
    },
  };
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
