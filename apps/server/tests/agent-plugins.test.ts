import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compose } from '../src/composition/index.js';

test('agent plugin upload, activation, guidance and digest-bound removal use the same installed package', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-agent-plugins-'));
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, modules: [] });
  t.after(async () => { await host.close(); await rm(root, { recursive: true, force: true }); });
  const call = (id: string, input: unknown) => host.dispatcher.call({ id, input }, 'agent');
  const archive = await readFile(new URL('./fixtures/agent-plugin.zip', import.meta.url));
  const sha256 = createHash('sha256').update(archive).digest('hex');
  const archiveBase64 = archive.toString('base64');
  const bad = await call('agent_plugins.install', { archiveBase64, sha256: '0'.repeat(64) });
  assert.ok(!bad.ok && bad.code === 'invalid_input');
  assert.deepEqual(await call('agent_plugins.list', {}), { ok: true, value: [] });
  const pluginId = 'draft-review';
  const installed = await call('agent_plugins.install', { archiveBase64, sha256 });
  assert.deepEqual(installed, { ok: true, value: { pluginId, digest: sha256, enabled: true } });
  assert.deepEqual(await call('agent_plugins.list', {}), { ok: true, value: [
    { pluginId, version: '1.0.0', description: 'Review a draft', enabled: true, archiveDigests: [sha256], skills: ['review'] },
  ] });
  const guidance = { pluginId, skill: 'review' };
  assert.deepEqual(await call('agent_plugins.set_enabled', { pluginId, enabled: false }),
    { ok: true, value: { pluginId, enabled: false } });
  const hidden = await call('agent_plugins.read_skill', guidance);
  assert.ok(!hidden.ok && hidden.code === 'not_found');
  assert.deepEqual(await call('agent_plugins.set_enabled', { pluginId, enabled: true }),
    { ok: true, value: { pluginId, enabled: true } });
  const loaded = await call('agent_plugins.read_skill', guidance);
  assert.ok(loaded.ok && JSON.stringify(loaded.value).includes('Check the draft for clarity.'));
  assert.deepEqual(host.approvals.list('owner'), []);
  const input = { pluginId, archiveDigests: [sha256] };
  const pending = await call('agent_plugins.remove', input);
  assert.ok(!pending.ok && pending.code === 'approval_required');
  const [card] = host.approvals.list('owner');
  assert.ok(card);
  await host.approvals.respond({ id: card.id, approve: true }, 'owner');
  assert.deepEqual(await host.dispatcher.call({ id: card.tool, input, approval: card.id }, 'owner'),
    { ok: true, value: { pluginId, removedDigests: [sha256] } });
  assert.deepEqual(await call('agent_plugins.list', {}), { ok: true, value: [] });
});
