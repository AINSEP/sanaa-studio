import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compose } from '../src/composition/index.js';

test('Word Count runs only while installed and enabled, including after restart', async t => {
  const root = await mkdtemp(join(tmpdir(), 'studio-plugin-'));
  const boot = () => compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, modules: [] });
  let host = await boot();
  t.after(async () => { await host.close(); await rm(root, { recursive: true, force: true }); });
  const call = (id: string, input: unknown) => host.dispatcher.call({ id, input }, 'agent');
  const target = { pluginId: 'word-count' };
  const preview = () => call('plugins.check', { ...target, text: 'A short caption' });
  assert.deepEqual(await call('plugins.list', {}), { ok: true, value: [] });
  assert.deepEqual(await call('plugins.install', target), { ok: true, value: { ...target, enabled: true } });
  assert.deepEqual(await preview(), { ok: true, value: { count: 3 } });
  await host.close();
  host = await boot();
  assert.deepEqual(await preview(), { ok: true, value: { count: 3 } });
  await call('plugins.set_enabled', { ...target, enabled: false });
  const disabled = await preview();
  assert.ok(!disabled.ok && disabled.code === 'unavailable');
  const pending = await call('plugins.remove', target);
  assert.ok(!pending.ok && pending.code === 'approval_required');
  const [card] = host.approvals.list('owner');
  assert.ok(card);
  await host.approvals.respond({ id: card.id, approve: true }, 'owner');
  assert.deepEqual(await host.dispatcher.call({ id: card.tool, input: target, approval: card.id }, 'owner'),
    { ok: true, value: { removed: true } });
  assert.deepEqual(await call('plugins.list', {}), { ok: true, value: [] });
});
