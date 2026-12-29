import { randomUUID } from 'node:crypto';
import { createTimeoutScheduler } from '@jini-ai/daemon/scheduler';
import { askOnce, createSurfaceExchangeStore } from '@jini-ai/daemon/surface-exchanges';
import { Refusal } from '@sanaa/contracts';
import type { Secrets, SecretTarget } from './tools.js';

type EntryRequest = { action: 'add'; label: string } | ({ action: 'replace' } & SecretTarget);
type PendingEntry = EntryRequest & { entryId: string };
const principalId = 'studio-owner';
const channel = 'studio-secret-entry';
export function secretEntry(store: Secrets) {
  const exchanges = createSurfaceExchangeStore({ scheduler: createTimeoutScheduler({}), clock: { nowMs: Date.now },
    idGenerator: { newId: randomUUID }, defaultChannel: channel });
  const ending = new AbortController();
  const pending = new Map<string, PendingEntry>();
  return {
    list: () => [...pending.values()],
    stop: () => ending.abort(),
    async request(request: EntryRequest, callerSignal?: AbortSignal) {
      const signal = callerSignal ? AbortSignal.any([callerSignal, ending.signal]) : ending.signal;
      signal.throwIfAborted();
      const exchange = exchanges.open({ binding: { toolId: 'secrets.' + request.action, principalId, channel },
        // This emission is read by the authenticated Secrets page. It carries only the target.
        emit: async () => { pending.set(exchange.id, { ...request, entryId: exchange.id }); },
      }, { singleAnswer: true });
      const close = () => exchange.close({});
      signal.addEventListener('abort', close, { once: true });
      try {
        const answer = await askOnce({ exchange, emission: { channel, payload: {} } });
        signal.throwIfAborted();
        if (answer.status !== 'received' || typeof answer.params.value !== 'string') {
          throw new Refusal('unavailable', 'The owner did not submit a credential.');
        }
        return request.action === 'add' ? await store.add({ label: request.label, value: answer.params.value,
          endpoint: typeof answer.params.endpoint === 'string' ? answer.params.endpoint : undefined })
          : await store.replace({ id: request.id, revision: request.revision, value: answer.params.value });
      } finally {
        signal.removeEventListener('abort', close);
        pending.delete(exchange.id);
      }
    },
    supply(entryId: string, payload?: { value: string; endpoint?: string }) {
      // The only caller is the owner-session route. Nothing from this delivery enters chat.
      const result = exchanges.deliver({ exchangeId: entryId, principalId, params: payload ?? {} },
        { channel, respondedBy: 'human' });
      if (!result.ok) throw new Refusal('not_found', 'This credential request is no longer pending.');
      pending.delete(entryId);
      return { accepted: true };
    },
  };
}
