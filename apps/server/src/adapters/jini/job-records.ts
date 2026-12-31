import type { ObservabilitySignalSink } from '@jini-ai/core/contracts/observability-module';
import type { ModuleJobRun } from '@sanaa/contracts';

export function bindJobRuns(signals: ObservabilitySignalSink | undefined) {
  return (queue: string, name: string) => signals && ((run: ModuleJobRun) => {
    const { id, state, enqueuedAt, startedAt, endedAt, code } = run;
    const at = run.enqueuedAt === null ? run.endedAt : endedAt ?? startedAt ?? run.enqueuedAt;
    signals.record({ kind: 'job_run', at, jobId: id, name, queue,
      state: state === 'cancelled' ? 'canceled' : state, attempt: 1, maxAttempts: 1,
      enqueuedAt, startedAt: startedAt ?? null, endedAt: endedAt ?? null, errorCode: code ?? null });
  });
}
