import type { AiTraceSink } from '@jini-ai/core/contracts/ai-trace';

type WorkerTraceLease = { aiTrace: AiTraceSink; close(): Promise<void> };
export type PendingTrace = Promise<WorkerTraceLease | undefined>;

const MAX_TRACE_OPEN_ATTEMPTS = 3;

/** A failed open can be retried on a later turn. The worker owns any successful lease until shutdown. */
export function createWorkerTrace(open: () => Promise<WorkerTraceLease>, reportFailure: (error: unknown) => void) {
  let attempts = 0;
  let pending: PendingTrace | undefined;
  let closing: Promise<void> | undefined;

  function get(): PendingTrace | undefined {
    if (closing) return undefined;
    if (pending) return pending;
    if (attempts >= MAX_TRACE_OPEN_ATTEMPTS) return undefined;

    attempts += 1;
    pending = Promise.resolve().then(open).catch(error => {
      pending = undefined;
      reportFailure(error);
      return undefined;
    });
    return pending;
  }

  async function release(): Promise<void> {
    try { await (await pending)?.close(); }
    catch (error) { reportFailure(error); }
  }

  return { get, close: () => closing ??= release() };
}
