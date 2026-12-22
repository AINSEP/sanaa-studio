import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import type { ChatProvider } from '@sanaa/chat';
import { providerId, type ProviderStatus, type SqlPort } from '@sanaa/contracts';
import { z } from 'zod';
import { accessMode, createAgentClient, sessionScope, threadDirectory } from '@sanaa/chat-agent';
import { createSettingsStore } from '../src/adapters/sql/settings.js';
import { compose } from '../src/composition/index.js';

const inventory: ProviderStatus[] = [
  { id: 'claude', installed: true, auth: 'signed-in' }, { id: 'codex', installed: false, auth: 'unknown' },
  { id: 'opencode', installed: false, auth: 'unknown' }, { id: 'gemini', installed: true, auth: 'unsupported' },
];

test('each provider has its own session scope, so adding one leaves the others unchanged', () => {
  const rest = ['default', 'bypass', 'thread'];
  assert.deepEqual(JSON.parse(sessionScope('opencode', rest)), ['cli-v1', 'opencode', 'subq/subq-savant-1.4', ...rest]);
  assert.deepEqual(JSON.parse(sessionScope('claude', rest)), ['cli-v1', 'claude', 'sonnet', ...rest]);
  assert.notEqual(sessionScope('claude', rest), sessionScope('codex', rest));
  const client = createAgentClient({ entry: 'agent.mjs', execPath: process.execPath, electron: false, cwd: '.', state: 'state',
    endpoint: () => '', commandGuidance: '' });
  assert.equal(client.sessionScope('claude', 'work'),
    sessionScope('claude', ['default', accessMode, join('work', 'agent-state', threadDirectory)]), 'Stored chats keep resuming.');
});

test('the selected chat provider survives a server restart', async () => {
  const root = await mkdtemp(resolve('.cache/chat-selection-'));
  const agent = { inventory: async () => inventory, async run() { return {}; } } satisfies ChatProvider;
  const open = () => compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, agent });
  const call = async (host: Awaited<ReturnType<typeof open>>, id: string, input: unknown) => {
    const reply = await host.dispatcher.call({ id, input }, 'owner');
    assert.ok(reply.ok, JSON.stringify(reply));
    return reply.value;
  };
  try {
    const first = await open();
    try { assert.deepEqual(await call(first, 'chat.provider.select', { provider: 'opencode' }), { selected: 'opencode' }); }
    finally { await first.close(); }
    const second = await open();
    try { assert.equal(z.object({ selected: providerId }).parse(await call(second, 'chat.providers', {})).selected, 'opencode'); }
    finally { await second.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('settings fall back when the stored value is missing, malformed or unsupported', async () => {
  for (const value_json of [undefined, '{', '"unsupported"']) {
    const rows = value_json === undefined ? [] : [{ key: 'chat.provider', value_json }, { key: 'localAccess', value_json }];
    const sql = { query: async () => ({ rows, affected: 0 }) } satisfies SqlPort;
    const store = createSettingsStore({ sql, now: Date.now });
    assert.equal(await store.chatProvider(), undefined);
    assert.equal((await store.read()).localAccess, 'open');
  }
});
