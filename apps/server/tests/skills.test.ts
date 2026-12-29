import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compose } from '../src/composition/index.js';

const markdown = '---\nname: review\ndescription: Review a draft\n---\nCheck the draft for clarity.';

test('standalone skills survive restart, follow activation, and require review only for removal', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-skills-'));
  const boot = () => compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, modules: [] });
  let host = await boot();
  t.after(async () => { await host.close(); await rm(root, { recursive: true, force: true }); });
  const call = (id: string, input: unknown, caller: 'owner' | 'agent' = 'agent') => host.dispatcher.call({ id, input }, caller);
  assert.deepEqual(await call('skills.list', {}), { ok: true, value: [] });
  const added = await call('skills.add', { markdown }, 'owner');
  const skill = { toolId: 'skill_review', name: 'review', description: 'Review a draft', enabled: true };
  assert.deepEqual(added, { ok: true, value: skill });
  await host.close();
  host = await boot();

  assert.deepEqual(await call('skills.list', {}), { ok: true, value: [skill] });
  const target = { toolId: skill.toolId };
  assert.deepEqual(await call('skills.set_enabled', { ...target, enabled: false }), { ok: true, value: { updated: true } });
  const hidden = await call('skills.read', target);
  assert.ok(!hidden.ok && hidden.code === 'not_found');
  assert.deepEqual(await call('skills.set_enabled', { ...target, enabled: true }), { ok: true, value: { updated: true } });
  const loaded = await call('skills.read', target);
  assert.ok(loaded.ok && JSON.stringify(loaded.value).includes('Check the draft for clarity.'));
  assert.deepEqual(host.approvals.list('owner'), []);

  const pending = await call('skills.remove', target, 'owner');
  assert.ok(!pending.ok && pending.code === 'approval_required');
  const [card] = host.approvals.list('owner');
  assert.ok(card);
  await host.approvals.respond({ id: card.id, approve: true }, 'owner');
  assert.deepEqual(await host.dispatcher.call({ id: 'skills.remove', input: target, approval: card.id }, 'owner'),
    { ok: true, value: { removed: true } });
  assert.deepEqual(await call('skills.list', {}), { ok: true, value: [] });
});
