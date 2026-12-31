import assert from 'node:assert/strict';
import { bindLibrary } from '../src/bind.js';
import test from 'node:test';
import { exampleId } from '@sanaa/contracts';
import { migrations } from '../index.js';
import { createLibraryRepos } from '../src/adapters/sql/repos.js';
import { createMemoryLibrary, libraryFiles, libraryImages, runLibraryContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

test('library memory repository satisfies the library contract', () => runLibraryContract(createMemoryLibrary()));
test('library SQL repository satisfies the library contract', async () => {
  const db = await testDatabase(migrations);
  try { await runLibraryContract(createLibraryRepos(db.port)); }
  finally { db.close(); }
});

test('kind filters page through matches and counts cover the whole scope', async () => {
  const repo = createMemoryLibrary();
  const { service } = bindLibrary({ ...repo, files: libraryFiles, images: libraryImages, clock: () => 42 });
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
  assert.deepEqual(await service.counts({ query: 'batch' }), { all: 105, images: 53, audio: 0, videos: 52, trash: 1 });
});

test('the stored Library lists the newest media first, across pages', async () => {
  const db = await testDatabase(migrations);
  try {
    const repos = createLibraryRepos(db.port);
    const { service } = bindLibrary({ ...repos, files: libraryFiles, images: libraryImages, clock: () => 42 });
    const ids = ['c', 'a', 'd', 'b'].map(digit => '00000000-0000-4000-8000-00000000000' + digit);
    for (const [index, id] of ids.entries()) {
      await repos.assets.insert({
        id, blob: 'a'.repeat(64), bytes: 1, createdAt: [1, 3, 3, 2][index]!, folderId: null, name: 'Shot',
        mime: 'image/png', probe: {}, provenance: null, trashedAt: null,
      });
    }
    const first = await service.list({ limit: 2 });
    const rest = await service.list({ limit: 2, after: first.next });
    assert.deepEqual([...first.items, ...rest.items].map(item => item.id), [ids[2], ids[1], ids[3], ids[0]]);
    assert.equal(rest.next, undefined);
  } finally { db.close(); }
});

test('a distinct import is numbered once, and other imports keep the name they ask for', async () => {
  const db = await testDatabase(migrations);
  try {
    const { service } = bindLibrary({ ...createLibraryRepos(db.port), files: libraryFiles, images: libraryImages, clock: () => 42 });
    const request = (digit: string, distinct?: boolean) => {
      const id = '00000000-0000-4000-8000-00000000000' + digit;
      return { id, uploadId: id, name: 'Slide.png', folderId: null, ...distinct && { distinct } };
    };
    assert.equal((await service.import(request('1', true))).name, 'Slide.png');
    assert.equal((await service.import(request('2', true))).name, 'Slide-2.png');
    assert.equal((await service.import(request('2', true))).name, 'Slide-2.png', 'A repeated request keeps its first name.');
    assert.equal((await service.import(request('3'))).name, 'Slide.png');
  } finally { db.close(); }
});

test('asset.look points other kinds of file to the tool that can show them', async () => {
  const hints = { 'video/mp4': /video\.poster/, 'application/pdf': /pdf\.look/, 'audio/mpeg': /nothing to see/,
    'image/vnd.adobe.photoshop': /photo\.export \(format png\)/ } as const;
  for (const [mime, hint] of Object.entries(hints)) {
    const files = { ...libraryFiles, accept: async () => ({ blob: 'a'.repeat(64), mime: mime as keyof typeof hints, bytes: 24, probe: {} }) };
    const { service } = bindLibrary({ ...createMemoryLibrary(), files, images: libraryImages, clock: () => 42 });
    await service.import({ id: exampleId, uploadId: exampleId, name: 'File', folderId: null });
    await assert.rejects(service.look({ id: exampleId, maxSize: 100 }), hint);
  }
});

test('a PSD stays a project, and is counted with the images and listed with them when asked', async () => {
  const repo = createMemoryLibrary();
  const { service } = bindLibrary({ ...repo, files: libraryFiles, images: libraryImages, clock: () => 42 });
  for (const [id, mime] of [['1', 'image/png'], ['2', 'image/vnd.adobe.photoshop']] as const) {
    await repo.assets.insert({ id, blob: 'a'.repeat(64), bytes: 1, createdAt: 1, folderId: null, name: 'Art', mime, probe: {}, provenance: null, trashedAt: null });
  }
  const ids = async (input: Parameters<typeof service.list>[0]) => (await service.list(input)).items.map(item => item.id).sort();
  assert.deepEqual(await ids({ limit: 10, kind: 'image' }), ['1'], 'Pickers of images never get a file a page cannot draw.');
  assert.deepEqual(await ids({ limit: 10, kind: 'image', includePsd: true }), ['1', '2']);
  assert.deepEqual(await ids({ limit: 10, kind: 'project' }), ['2']);
  assert.equal((await service.counts({})).images, 2);
});

test('Library image browsing includes vectors and scoped audio counts match active sounds', async () => {
  const repo = createMemoryLibrary();
  const { service } = bindLibrary({ ...repo, files: libraryFiles, images: libraryImages, clock: () => 42 });
  const media = ['image/svg+xml', 'audio/wav', 'audio/mpeg', 'audio/flac'] as const;
  for (const [i, mime] of media.entries()) {
    await repo.assets.insert({ id: String(i), blob: 'a'.repeat(64), bytes: 50, createdAt: 1, folderId: i === 3 ? exampleId : null,
      name: 'Mix', mime, probe: {}, provenance: null, trashedAt: i === 2 ? 1 : null });
  }
  const scope = { folderId: null, query: 'mix' };
  const list = async (kind?: 'audio' | 'image' | 'vector', includePsd?: boolean) =>
    (await service.list({ ...scope, kind, includePsd, limit: 10 })).items.map(item => item.mime);
  assert.deepEqual(await list('audio'), ['audio/wav']);
  assert.deepEqual(await list('vector'), ['image/svg+xml']);
  assert.deepEqual(await list('image'), []);
  assert.deepEqual(await list('image', true), ['image/svg+xml']);
  assert.deepEqual(await service.counts(scope), { all: 2, images: 1, audio: 1, videos: 0, trash: 1 });
});
