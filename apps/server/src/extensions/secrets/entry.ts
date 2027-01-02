import { randomUUID } from 'node:crypto';
import { createTimeoutScheduler } from '@jini-ai/daemon/scheduler';
import { askOnce, createSurfaceExchangeStore } from '@jini-ai/daemon/surface-exchanges';
import { Refusal } from '@sanaa/contracts';
import type { Secrets, SecretTarget } from './tools.js';

type EntryRequest = { action: 'add'; label: string } | ({ action: 'replace' } & SecretTarget);
/** `written` settles once the store has the value, or has failed to take it. */
type PendingEntry = { entry: EntryRequest & { entryId: string }; written: Promise<void> };
const principalId = 'studio-owner';
const channel = 'studio-secret-entry';
export function secretEntry(store: Secrets) {
  const exchanges = createSurfaceExchangeStore({ scheduler: createTimeoutScheduler({}), clock: { nowMs: Date.now },
    idGenerator: { newId: randomUUID }, defaultChannel: channel });
  const ending = new AbortController();
  const pending = new Map<string, PendingEntry>();
  return {
    list: () => [...pending.values()].map(({ entry }) => entry),
    stop: () => ending.abort(),
    async request(request: EntryRequest, callerSignal?: AbortSignal) {
      const signal = callerSignal ? AbortSignal.any([callerSignal, ending.signal]) : ending.signal;
      signal.throwIfAborted();
      let settle!: (write?: Promise<never>) => void;
      const written = new Promise<void>(resolve => { settle = resolve; });
      // Only an answer from the owner waits for it.
      written.catch(() => undefined);
      const exchange = exchanges.open({ binding: { toolId: 'secrets.' + request.action, principalId, channel },
        // This emission is read by the authenticated Secrets page. It carries only the target.
        emit: async () => { pending.set(exchange.id, { entry: { ...request, entryId: exchange.id }, written }); },
      }, { singleAnswer: true });
      const close = () => exchange.close({});
      signal.addEventListener('abort', close, { once: true });
      try {
        const answer = await askOnce({ exchange, emission: { channel, payload: {} } });
        signal.throwIfAborted();
        if (answer.status !== 'received' || typeof answer.params.value !== 'string') {
          throw new Refusal('unavailable', 'The owner did not submit a credential.');
        }
        const saved = request.action === 'add' ? await store.add({ label: request.label, value: answer.params.value,
          endpoint: typeof answer.params.endpoint === 'string' ? answer.params.endpoint : undefined })
          : await store.replace({ id: request.id, revision: request.revision, value: answer.params.value });
        settle();
        return saved;
      } catch (error) {
        settle(Promise.reject(error));
        throw error;
      } finally {
        signal.removeEventListener('abort', close);
        pending.delete(exchange.id);
      }
    },
    /** Accepted once the value is stored. A write that fails is the owner's to know as well as the caller's. */
    async supply(entryId: string, payload?: { value: string; endpoint?: string }) {
      // The only caller is the owner-session route. Nothing from this delivery enters chat.
      const written = pending.get(entryId)?.written;
      const result = exchanges.deliver({ exchangeId: entryId, principalId, params: payload ?? {} },
        { channel, respondedBy: 'human' });
      if (!result.ok) throw new Refusal('not_found', 'This credential request is no longer pending.');
      pending.delete(entryId);
      if (payload) await written;
      return { accepted: true };
    },
  };
}
