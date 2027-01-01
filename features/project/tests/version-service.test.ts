import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId as id } from '@sanaa/contracts';
import { otio } from '@sanaa/project-formats';
import { testDatabase } from '../../../development/test-support/sql.js';
import { migrations } from '../index.js';
import { cut } from '../testing/fixture.js';
import { createProjectRepo, createVersionStore } from '../src/adapters/sql/repo.js';
import { projectVersions } from '../src/versions/index.js';

test('stale saves leave the named point intact and restore captures a new backup', async t => {
  const db = await testDatabase(migrations);
  t.after(() => db.close());
  const projects = createProjectRepo(db.port);
  const live = { id, revision: 1, document: otio.read(JSON.stringify(cut)) };
  assert.ok(await projects.insert(live));
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  let index = 0;
  const versions = projectVersions(projects, createVersionStore(db.port), {
    clock: () => 1000 + index, versionId: () => ids[index++]!,
  });
  const first = await versions.save({ id, revision: 1, name: 'Opening' });
  await assert.rejects(versions.save({ id, revision: 0, name: 'Old' }), { code: 'conflict' });
  assert.deepEqual(await versions.list({ id }), [first]);
  const { backup, project } = await versions.restore({ id, revision: 1, versionId: first.versionId });
  assert.deepEqual([first.versionId, backup.versionId], ids);
  assert.deepEqual([first.createdAt, backup.createdAt], [1001, 1002]);
  assert.notEqual(backup.versionId, first.versionId);
  assert.equal(backup.revision, 1);
  assert.deepEqual(project, { ...live, revision: 2 });
});
