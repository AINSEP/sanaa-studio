import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProviderStatus } from '@sanaa/contracts';
import type { StudioApi } from '../src/shared/api.js';
import { modelStatus, useChatInventory } from '../src/shared/chat-providers.js';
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

test('the CLIs read as being checked until the first answer, and as not known when none comes', async () => {
  let fail!: (error: Error) => void;
  const { hook } = inventory(() => new Promise((_, reject) => { fail = reject; }));
  const t = ((key: string) => key) as Parameters<typeof modelStatus>[1];
  const shown = () => [...new Set(hook.current.providers.map(row => modelStatus(row, t)))];
  assert.deepEqual(shown(), ['Checking…']);
  await hook.settle();
  fail(new Error('No answer'));
  await hook.settle();
  assert.deepEqual(shown(), ['Status not known']);
  hook.unmount();
});

test('the selected CLI is shown while the others are still being checked', async () => {
  const known = { id: 'codex', installed: true, auth: 'signed-in' };
  let finish!: () => void;
  const rest = new Promise<void>(resolve => { finish = resolve; });
  let reads = 0;
  const { hook } = inventory(async () => {
    reads += 1;
    if (reads === 1) return { ok: true, value: { providers: [known, { id: 'claude', installed: false, auth: 'unknown', checking: true }], selected: 'codex' } };
    await rest;
    return { ok: true, value: { providers: [known, { id: 'claude', installed: true, auth: 'signed-out' }], selected: 'codex' } };
  });
  await hook.settle();
  assert.equal(hook.current.checking, false, 'The chat can be used with the selected CLI.');
  assert.deepEqual(hook.current.providers.map(row => row.checking ?? false), [false, true]);
  finish();
  await hook.settle();
  assert.deepEqual(hook.current.providers.map(row => row.auth), ['signed-in', 'signed-out']);
  hook.unmount();
});

test('rows still being checked are shown as not known when the second read fails', async () => {
  const known = { id: 'codex', installed: true, auth: 'signed-in' };
  let reads = 0;
  const { hook } = inventory(async () => {
    reads += 1;
    if (reads > 1) return { ok: false, code: 'unavailable', message: 'No' };
    return { ok: true, value: { providers: [known, { id: 'claude', installed: false, auth: 'unknown', checking: true }], selected: 'codex' } };
  });
  await hook.settle();
  assert.equal(hook.current.failed, 'check');
  const t = ((key: string) => key) as Parameters<typeof modelStatus>[1];
  assert.deepEqual(hook.current.providers.map(row => [row.id, row.checking ?? false, modelStatus(row, t)]),
    [['codex', false, 'Signed in'], ['claude', false, 'Status not known']]);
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
