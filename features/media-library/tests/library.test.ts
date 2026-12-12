import assert from 'node:assert/strict';
import { bindLibrary } from '../src/bind.js';
import test from 'node:test';
import { migrations } from '../index.js';
import { createLibraryRepos } from '../src/adapters/sql/repos.js';
import { createMemoryLibrary, libraryFiles, runLibraryContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

test('library memory repository satisfies the library contract', () => runLibraryContract(createMemoryLibrary()));
test('library SQL repository satisfies the library contract', async () => {
  const db = await testDatabase(migrations);
  try { await runLibraryContract(createLibraryRepos(db.port)); }
  finally { db.close(); }
});

test('kind filters page through matches and counts cover the whole scope', async () => {
  const repo = createMemoryLibrary();
  const { service } = bindLibrary({ ...repo, files: libraryFiles, clock: () => 42 });
  for (let i = 0; i < 106; i++) {
    await repo.assets.insert({
      id: String(i).padStart(3, '0'), blob: 'a'.repeat(64), bytes: 50, createdAt: 1, folderId: null, name: 'Batch',
      mime: i % 2 ? 'video/mp4' : 'image/png', probe: {}, provenance: null, trashedAt: i === 105 ? 1 : null,
    });
  }
  const first = await service.list({ kind: 'video', limit: 50 });
  assert.equal(first.items.length, 50);
  assert.ok(first.items.every(item => item.mime === 'video/mp4'));
  assert.ok(first.next);
  assert.equal((await service.list({ kind: 'video', limit: 50, after: first.next })).items.length, 2);
  assert.deepEqual(await service.counts({ query: 'batch' }), { all: 105, images: 53, videos: 52, trash: 1 });
});
