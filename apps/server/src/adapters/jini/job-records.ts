import type { ObservabilitySignalSink } from '@jini-ai/core/contracts/observability-module';
import type { ModuleJobRun } from '@sanaa/contracts';
import { AsyncLocalStorage } from 'node:async_hooks';

type Pending = { count: number; running: number; activity(): void };
type Job = { owner: Pending; running: boolean };
export const chatJobs = new AsyncLocalStorage<Pending>();

export function bindJobRuns(signals: ObservabilitySignalSink | undefined) {
  return (queue: string, name: string) => {
    const owners = new Map<string, Job>();
    return (run: ModuleJobRun) => {
      const { id, state, enqueuedAt, startedAt, endedAt, code } = run;
      track(owners, queue, run);
      const at = run.enqueuedAt === null ? run.endedAt : endedAt ?? startedAt ?? run.enqueuedAt;
      signals?.record({ kind: 'job_run', at, jobId: id, name, queue,
        state: state === 'cancelled' ? 'canceled' : state, attempt: 1, maxAttempts: 1,
        enqueuedAt, startedAt: startedAt ?? null, endedAt: endedAt ?? null, errorCode: code ?? null });
    };
  };
}

function track(owners: Map<string, Job>, queue: string, { id, state }: ModuleJobRun) {
  // Workers can drain another turn's queue. Only enqueue identifies the caller. Installs start immediately.
  if (state === 'queued' || (queue === 'installs' && state === 'running')) {
    const owner = chatJobs.getStore();
    if (owner && !owners.has(id)) {
      owners.set(id, { owner, running: false });
      owner.count++;
    }
  }
  updateJob(owners, id, state);
}

function updateJob(owners: Map<string, Job>, id: string, state: ModuleJobRun['state']) {
  const job = owners.get(id);
  if (!job || state === 'queued') return;
  if (state === 'running') {
    if (!job.running) job.owner.running++;
    job.running = true;
    return;
  }
  if (job.running) {
    job.owner.running--;
    job.owner.activity();
  }
  job.owner.count--;
  owners.delete(id);
}
