import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { bindFonts, migrations, type CatalogPackage } from '../index.js';
import { createFontRepo } from '../src/adapters/sql/repo.js';
import { fixtureCatalog, memoryFontRepo, memoryFontStorage, runFontCatalogContract, runFontEngineContract, runFontRepoContract, runFontStorageContract } from '../testing/index.js';
import { createDiskFontStorage, createGoogleFontCatalog, createOpenTypeEngine } from '../../../packages/font-engines/src/index.js';
import { buildIndex } from '../../../packages/font-engines/src/catalog-index.js';
import { fetchBytes } from '../../../packages/font-engines/src/http.js';
import { testDatabase } from '../../../development/test-support/sql.js';

const bytes = await readFile(new URL('./fixtures/Abel-Regular.ttf', import.meta.url));
const notice = await readFile(new URL('./fixtures/OFL.txt', import.meta.url));
const abel: CatalogPackage = { family: { key: 'abel', name: 'Abel', license: 'OFL-1.1' }, files: [{ name: 'Abel-Regular.ttf', bytes }],
  notice: { name: 'OFL.txt', bytes: notice } };
const commit = 'a'.repeat(40);

test('fixture catalog conforms', () => runFontCatalogContract(fixtureCatalog([abel]), abel));
test('Google catalog conforms using HTTP fixtures and retains browse results after a failed refresh', async () => {
  let online = true;
  let now = 1;
  const catalog = createGoogleFontCatalog({ fetch: async url => {
    if (!online) throw new TypeError('Network is unavailable.');
    return catalogResponse(String(url));
  }, now: () => now });
  await runFontCatalogContract(catalog, abel);
  assert.equal((await catalog.browse()).items.length, 2, 'Only supported licensed families with notices are listed.');
  assert.equal((await catalog.download('apache-example')).family.license, 'Apache-2.0', 'An Apache-licensed family is installable.');
  online = false;
  now += 25 * 60 * 60_000;
  assert.equal((await catalog.browse()).status, 'cached', 'A refresh failure serves the previous catalog.');
  await assert.rejects(catalog.download('abel'), { code: 'unavailable' }, 'Offline downloads return an actionable refusal.');
  const cold = createGoogleFontCatalog({ fetch: async () => { throw new TypeError('Offline'); }, now: () => 1 });
  assert.deepEqual(await cold.browse(), { items: [], status: 'offline' }, 'A cold offline browse is not a failure.');
});

function catalogResponse(url: string) {
  if (url.includes('/git/trees/')) return Response.json({ sha: commit, truncated: false, tree: [
    blob('ofl/abel/Abel-Regular.ttf', bytes.length), blob('ofl/abel/OFL.txt', notice.length),
    blob('apache/apache-example/Example.ttf', bytes.length), blob('apache/apache-example/LICENSE.txt', notice.length),
    blob('ofl/no-notice/Missing.ttf', bytes.length), blob('ufl/nope/Nope.ttf', bytes.length),
  ] });
  if (url.includes('/metadata/')) return Response.json({ familyMetadataList: [{ family: 'Abel' }, { family: 'Apache Example' }] });
  assert.ok(url.includes('/' + commit + '/'), 'Font bytes and notice use the same pinned source revision.');
  return new Response(new Uint8Array(url.endsWith('.ttf') ? bytes : notice));
}
const blob = (path: string, size: number) => ({ type: 'blob', path, size });

test('memory font storage conforms', () => runFontStorageContract(memoryFontStorage()));
test('disk font storage conforms', async () => {
  const root = await mkdtemp(resolve('.cache', 'font-files-'));
  try { await runFontStorageContract(createDiskFontStorage(root)); } finally { await rm(root, { recursive: true, force: true }); }
});
test('memory font repository conforms', () => runFontRepoContract(memoryFontRepo()));
test('SQLite font repository conforms', async () => {
  const db = await testDatabase(migrations);
  try { await runFontRepoContract(createFontRepo(db.port)); } finally { db.close(); }
});
test('OpenType engine conforms against a real typeface', () => runFontEngineContract(createOpenTypeEngine(), { name: 'Abel', bytes }));

test('local fonts work offline and catalog installs preserve licenses', async () => {
  let offline = true;
  const storage = memoryFontStorage();
  const { service } = bindFonts({ catalog: fixtureCatalog([abel], { isOffline: () => offline }),
    records: memoryFontRepo(), storage, engine: createOpenTypeEngine(), readUpload: async () => bytes,
    releaseUpload: async () => undefined, report: assert.fail });
  const id = crypto.randomUUID();
  assert.equal((await service.search({ query: '', offset: 0, limit: 50 })).status, 'offline', 'An offline search has an explicit status.');
  const local = await service.install({ id, uploadId: crypto.randomUUID() });
  assert.deepEqual(local.source, { kind: 'local', license: null }, 'Studio does not infer a license for local files.');
  assert.match((await service.outline({ id, text: 'Studio' }))!, /^M/, 'Local font outlines work without the catalog.');
  offline = false;
  const catalog = await service.install({ id: crypto.randomUUID(), key: 'abel' });
  assert.equal(catalog.source.license, 'OFL-1.1', 'Catalog license is recorded in the library.');
  assert.deepEqual([...(await storage.read({ id: catalog.id, name: 'OFL.txt' }))!], [...notice], 'The actual notice is kept beside the font.');
  assert.deepEqual(await service.install({ id: crypto.randomUUID(), key: 'abel' }), catalog, 'Installing a family twice returns the same library ID.');
  await service.remove({ id });
  assert.equal(await service.outline({ id, text: 'Studio' }), null, 'Removed fonts fall back instead of breaking the renderer.');
});

function installer(upload: Uint8Array) {
  const storage = memoryFontStorage();
  const released: string[] = [];
  const { service } = bindFonts({ catalog: fixtureCatalog([abel]), records: memoryFontRepo(), storage,
    engine: createOpenTypeEngine(), readUpload: async () => upload,
    releaseUpload: async uploadId => { released.push(uploadId); }, report: assert.fail });
  return { service, storage, released };
}

test('a retried install replaces files left without a record', async () => {
  const { service, storage } = installer(bytes);
  const id = crypto.randomUUID();
  await storage.save({ id, files: [{ name: 'Abel-Regular.ttf', bytes }] });
  await service.install({ id, key: 'abel' });
  assert.deepEqual([...(await storage.read({ id, name: 'OFL.txt' }))!], [...notice], 'The retry publishes the whole family.');
});

test('a refused local font releases its upload', async () => {
  const { service, released } = installer(new TextEncoder().encode('not a font at all'));
  const uploadId = crypto.randomUUID();
  await assert.rejects(service.install({ id: crypto.randomUUID(), uploadId }), { code: 'invalid_input' });
  assert.deepEqual(released, [uploadId], 'The staged file is not kept for a font that cannot be installed.');
});

test('one invalid catalog family is skipped without losing the others', () => {
  const tree = ['abel', 'broken'].flatMap(key => [blob(`ofl/${key}/Face-Regular.ttf`, 1), blob(`ofl/${key}/OFL.txt`, 1)]);
  const index = buildIndex({ sha: commit, truncated: false, tree }, { names: [{ family: 'Abel' }, { family: 'Broken' + ' '.repeat(500) + '!' }] });
  assert.deepEqual(index.entries.map(entry => entry.family.key), ['abel'], 'The readable family is still listed.');
});

test('a failed stream cancel keeps the download error and releases the reader', async () => {
  const response = new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(2)); },
    cancel() { return Promise.reject(new Error('Cancel failed.')); },
  }));
  await assert.rejects(fetchBytes(async () => response, { url: 'https://example.test', limit: 1, signal: AbortSignal.timeout(5_000) }),
    { code: 'unavailable' });
  assert.equal(response.body!.locked, false, 'The reader lock is released.');
});
