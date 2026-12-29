import type { ObservabilitySignalSink } from '@jini-ai/core/contracts/observability-module';
import type { ModuleJobFailure } from '@sanaa/contracts';

export function bindJobFailures(signals: ObservabilitySignalSink | undefined, clock: () => number) {
  return (queue: string, name: string) => signals && (({ id, enqueuedAt, startedAt, code }: ModuleJobFailure) => {
    const at = clock();
    signals.record({ kind: 'job_run', at, jobId: id, name, queue, state: 'failed',
      attempt: 1, maxAttempts: 1, enqueuedAt, startedAt, endedAt: at, errorCode: code });
  });
}
