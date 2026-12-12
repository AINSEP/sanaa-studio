import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { bindFonts, migrations, type CatalogPackage } from '../index.js';
import { createFontRepo } from '../src/adapters/sql/repo.js';
import { fixtureCatalog, memoryFontRepo, memoryFontStorage, runFontCatalogContract, runFontEngineContract, runFontRepoContract, runFontStorageContract } from '../testing/index.js';
import { createDiskFontStorage, createGoogleFontCatalog, createOpenTypeEngine } from '../../../packages/font-engines/src/index.js';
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
