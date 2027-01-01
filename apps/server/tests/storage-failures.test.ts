import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { ok, type Outcome } from '@sanaa/contracts';
import { localTracePath, openTrace } from '@sanaa/trace-sqlite';
import { compose } from '../src/composition/index.js';
import { createErrors, operation } from '../src/errors.js';

function guidance(result: Outcome, expected: RegExp) {
  assert.ok(!result.ok && result.code === 'incident' && result.errorId);
  assert.match(result.message, expected);
}

test('one locked project write has one linked incident and can be retried', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-lock-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const path = localTracePath(root);
  const trace = await openTrace({ settings: { path, scenario: 'lock', commit: 'fixture', local: true } });
  assert.ok(trace?.local);
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false,
    trace: trace.local, observability: trace.observability });
  const other = new DatabaseSync(join(root, 'studio.sqlite'));
  const input = { id: randomUUID(), name: 'Private draft' };
  const create = () => host.dispatcher.call({ id: 'project.create', input }, 'owner');
  let result;
  try {
    other.exec('BEGIN IMMEDIATE');
    result = await create();
    other.exec('ROLLBACK');
    assert.equal((await create()).ok, true);
  } finally {
    other.close();
    await host.close();
    await trace.close();
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const rows = db.prepare('SELECT operation, message, span_id FROM errors').all();
    assert.equal(rows.length, 1, JSON.stringify(rows));
    assert.equal(rows[0]?.operation, 'project.create');
    assert.match(String(rows[0]?.message), /locked/);
    assert.doesNotMatch(JSON.stringify(rows), /Private draft/);
    assert.ok(db.prepare('SELECT 1 FROM spans WHERE span_id = ? AND failed = 1').get(String(rows[0]?.span_id)));
  } finally { db.close(); }
  guidance(result, /database.*try again/i);
});

if (process.getuid?.()) test('a read-only upload folder gives recovery instructions and leaves no partial file', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-upload-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, 'uploads');
  const { createMediaFiles } = await import('../src/adapters/media/files.js');
  const files = await createMediaFiles(root);
  context.after(() => files.close());
  const upload = () => operation(createErrors(), { name: 'http.request', work: async () =>
    ok(await files.stage(Buffer.alloc(20), { kind: 'font' })) });
  await chmod(folder, 0o500);
  const result = await upload().finally(() => chmod(folder, 0o700));
  assert.deepEqual(await readdir(folder), []);
  assert.equal((await upload()).ok, true);
  guidance(result, /write permission/i);
});

if (process.platform === 'linux') test('a full disk tells the owner to free space', async () => {
  const result = await operation(createErrors(), { name: 'http.request', work: async () => ok(await writeFile('/dev/full', 'data')) });
  guidance(result, /free.*space/i);
});
