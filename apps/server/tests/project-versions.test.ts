import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { exampleId as id, project } from '@sanaa/contracts';
import { openDatabase } from '../src/adapters/sql/database.js';
import { compose, migrations } from '../src/composition/index.js';

async function setup(t: TestContext) {
  const root = await mkdtemp(resolve('.cache', 'versions-'));
  const start = () => compose({ root, path: '', windows: false, parentPid: process.pid, pid: process.pid, modules: [] });
  let host = await start();
  t.after(async () => { await host.close(); await rm(root, { force: true, recursive: true }); });
  const call = (tool: string, input: object, approval?: string) => host.dispatcher.call({ id: tool, input, approval }, 'owner');
  async function value(tool: string, input: object, approval?: string) {
    const result = await call(tool, input, approval);
    assert.ok(result.ok, JSON.stringify(result));
    return result.value;
  }
  const live = project.parse(await value('project.create', { id, name: 'Preview' }));
  const list = () => value('project.version.list', { id });
  const save = async () => await value('project.version.save', { id, revision: 0, name: 'First' }) as { versionId: string };
  const card = async (previous?: string) => (await value('studio.approvals.list', {}) as { id: string; subject: { values: Record<string, unknown> } }[]).find(entry => entry.id !== previous)!;
  return { host, root, value, call, live, list, save, card, reopen: async () => { await host.close(); host = await start(); } };
}

test('versions survive reopening and restore both directions at fresh revisions', async t => {
  const { value, call, live, list, save, reopen } = await setup(t);
  assert.deepEqual(await list(), []);
  const first = await save();
  const target = { id, versionId: first.versionId };
  const edited = project.parse(await value('project.track.add', { id, revision: 0, kind: 'Audio' }));
  await reopen();
  assert.deepEqual(await list(), [first]);
  assert.deepEqual(await value('project.version.get', target), { ...first, document: live.document });
  const stale = await call('project.version.restore', { ...target, revision: 0 });
  assert.ok(!stale.ok && stale.code === 'conflict');
  assert.deepEqual(await list(), [first]);
  const restored = await value('project.version.restore', { ...target, revision: 1 }) as { project: unknown; backup: typeof first };
  assert.deepEqual(restored.project, { ...live, revision: 2 });
  assert.deepEqual(await list(), [restored.backup, first]);
  assert.deepEqual(await value('project.get', { id }), restored.project);
  assert.deepEqual(await value('project.history.list', { id }), { undo: [], redo: [], limit: 100 });
  const reversed = await value('project.version.restore', { id, versionId: restored.backup.versionId, revision: 2 });
  assert.deepEqual((reversed as typeof restored).project, { ...edited, revision: 3 });
});

test('version scope and owner approval protect individual points', async t => {
  const { value, call, list, save, card } = await setup(t);
  const first = await save();
  const target = { id, versionId: first.versionId };
  const other = crypto.randomUUID();
  await value('project.create', { id: other, name: 'Other' });
  const wrong = await call('project.version.get', { ...target, id: other });
  assert.ok(!wrong.ok && wrong.code === 'not_found');
  const asked = await call('project.version.delete', target);
  assert.ok(!asked.ok && asked.code === 'approval_required');
  assert.deepEqual(await list(), [first]);
  const ticket = await card();
  assert.equal(ticket.subject.values.version, 'First');
  assert.deepEqual(await value('project.version.delete', target, ticket.id), target);
  assert.deepEqual(await list(), []);
});

test('a full project refuses restore without evicting a point or editing the timeline', async t => {
  const { call, save, value, live, list } = await setup(t);
  const first = await save();
  for (let i = 1; i < 50; i++) await save();
  const before = await list();
  const refused = await call('project.version.restore', { id, versionId: first.versionId, revision: 0 });
  assert.ok(!refused.ok && refused.code === 'conflict');
  assert.deepEqual(await list(), before);
  assert.deepEqual(await value('project.get', { id }), live);
});

test('project deletion reviews changed versions and cleans up before ID reuse', async t => {
  const { call, save, value, card, list } = await setup(t);
  const change = { id, revision: 0 };
  await call('project.delete', change);
  const old = await card();
  await save();
  const expired = await call('project.delete', change, old.id);
  assert.ok(!expired.ok && expired.code === 'approval_required');
  await call('project.delete', change);
  const current = await card(old.id);
  assert.equal(current.subject.values.count, 1);
  await value('project.delete', change, current.id);
  await value('project.create', { id, name: 'New' });
  assert.deepEqual(await list(), []);
});

test('restoring a cut keeps Library bytes and the reverse restore recovers the linked clip', async t => {
  const { host, save, value } = await setup(t);
  const first = await save();
  const bytes = Buffer.from('0000ftypisom');
  const staged = await host.files.stage(bytes);
  const assetId = crypto.randomUUID();
  await host.library.import({ ...staged, id: assetId, name: 'Shot.mp4', folderId: null });
  const start = { value: 0, rate: 30 };
  const linked = project.parse(await value('project.clip.add', { id, revision: 0, track: 0, assetId, at: start,
    sourceStart: start, duration: { value: 30, rate: 30 } }));
  const { backup } = await value('project.version.restore', { id, versionId: first.versionId, revision: 1 }) as { backup: typeof first };
  const asset = await host.library.get(assetId);
  assert.deepEqual(await readFile(host.library.locate(asset).path), bytes);
  await value('project.version.restore', { id, versionId: backup.versionId, revision: 2 });
  assert.deepEqual(await value('project.get', { id }), { ...linked, revision: 3 });
});

test('a rejected timeline commit rolls back the new restore point', async t => {
  const { root, list, save, call, value, live } = await setup(t);
  const first = await save();
  const db = await openDatabase({ path: resolve(root, 'studio.sqlite'), migrations });
  try {
    await db.port.query({ text: 'CREATE TRIGGER reject_restore BEFORE UPDATE ON projects BEGIN SELECT RAISE(IGNORE); END' });
  } finally { db.close(); }
  const result = await call('project.version.restore', { id, revision: 0, versionId: first.versionId });
  assert.ok(!result.ok && result.code === 'conflict');
  assert.deepEqual(await list(), [first]);
  assert.deepEqual(await value('project.get', { id }), live);
});
