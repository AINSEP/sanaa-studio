import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProviderStatus } from '@sanaa/contracts';
import type { StudioApi } from '../src/shared/api.js';
import { useChatInventory } from '../src/shared/chat-providers.js';
import { pickerAgents } from '../src/shared/chat-settings/runtime.js';
import { runHook } from './run-hook.js';

function inventory(reply: () => Promise<unknown>) {
  const calls: string[] = [];
  const api = { invoke: async (id: string) => { calls.push(id); return reply(); } } as unknown as StudioApi;
  return { calls, hook: runHook(() => useChatInventory(api, true)) };
}

test('the inventory keeps the server\'s selected provider and only reads', async () => {
  const { hook, calls } = inventory(async () => ({ ok: true, value: { providers: [], selected: 'codex' } }));
  await hook.settle();
  assert.equal(hook.current.selected, 'codex');
  assert.equal(hook.current.failed, false);
  assert.deepEqual(calls, ['chat.providers']);
  hook.unmount();
});

test('a sign-in check that fails says so', async () => {
  const { hook } = inventory(async () => ({ ok: false, code: 'unavailable', message: 'No' }));
  await hook.settle();
  assert.equal(hook.current.failed, 'check');
  assert.equal(hook.current.checking, false);
  hook.unmount();
});

test('the picker keeps the retired Gemini row, once, after the model list arrives', () => {
  const t = ((key: string) => key) as Parameters<typeof pickerAgents>[0]['t'];
  const providers: ProviderStatus[] = [{ id: 'codex', installed: true, auth: 'signed-in' }, { id: 'gemini', installed: true, auth: 'unsupported' }];
  const rows = pickerAgents({ agents: [{ id: 'codex', name: 'Codex CLI', available: true },
    { id: 'gemini', name: 'Gemini CLI', retiredReason: 'Consumer sign-in retired' }], providers, t });
  assert.deepEqual(rows.map(row => row.id), ['codex', 'gemini']);
  assert.equal(rows.at(-1)!.retiredReason, 'Consumer sign-in retired');
  assert.deepEqual(pickerAgents({ agents: rows, providers, t }).map(row => row.id), ['codex', 'gemini']);
});
