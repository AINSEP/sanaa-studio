import { Refusal } from '@sanaa/contracts';
import type { PhotoEngine } from './ports.js';

/**
 * Tracks the engine's in-flight `inspect` calls for one activation. Each call gets its own abort, linked to the caller's
 * signal and the module's, so `dispose` can stop every one and wait until the engine has let go of its files, the same
 * way edit jobs are drained. After `dispose`, new calls refuse as unavailable.
 */
export function trackInspections(engine: PhotoEngine, moduleSignal: AbortSignal) {
  const active = new Set<{ controller: AbortController; settled: Promise<void> }>();
  let closed = false;
  const inspect: PhotoEngine['inspect'] = request => {
    if (closed) return Promise.reject(new Refusal('unavailable', 'PhotoCraft was removed.'));
    const controller = new AbortController();
    const work = engine.inspect({ ...request, signal: AbortSignal.any([request.signal, moduleSignal, controller.signal]) });
    const entry = { controller, settled: work.then(() => undefined, () => undefined) };
    active.add(entry);
    void entry.settled.then(() => active.delete(entry));
    return work;
  };
  return {
    engine: { presence: () => engine.presence(), status: signal => engine.status(signal), run: request => engine.run(request), runAny: request => engine.runAny(request), inspect, files: engine.files,
      document: request => engine.document({ ...request, signal: AbortSignal.any([request.signal, moduleSignal]) }) } satisfies PhotoEngine,
    async dispose() {
      closed = true;
      const pending = [...active];
      for (const entry of pending) entry.controller.abort(new Refusal('unavailable', 'PhotoCraft was removed.'));
      await Promise.all(pending.map(entry => entry.settled));
    },
  };
}
