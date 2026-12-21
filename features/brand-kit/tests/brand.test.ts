import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId } from '@sanaa/contracts';
import { bindBrands, migrations } from '../index.js';
import { createBrandRepo } from '../src/adapters/sql/repo.js';
import { memoryBrandRepo, runBrandRepoContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

test('memory brand repository conforms', () => runBrandRepoContract(memoryBrandRepo()));
test('SQLite brand repository conforms', async () => {
  const db = await testDatabase(migrations);
  try { await runBrandRepoContract(createBrandRepo(db.port)); } finally { db.close(); }
});
test('service validates selected IDs and forwards only requested style tokens', async () => {
  const calls: unknown[] = [];
  const { service } = bindBrands({ brands: memoryBrandRepo(),
    requireLogo: async id => { if (id !== exampleId) throw new Error('not an image'); },
    requireFont: async id => { if (id !== exampleId) throw new Error('not installed'); },
    canvas: { async apply(input) { calls.push(input); return { id: exampleId, revision: 1, name: 'Test', slug: 'test', pages: [] }; } },
  });
  const kit = { id: exampleId, name: 'Test', voice: 'Direct', fonts: [exampleId], logos: [exampleId], palette: [{ name: 'Green', color: '#009900' }] };
  await assert.rejects(service.create({ ...kit, logos: [crypto.randomUUID()] }), /not an image/, 'A logo must resolve through the image library.');
  await assert.rejects(service.create({ ...kit, fonts: [crypto.randomUUID()] }), /not installed/, 'A font must resolve through the font library.');
  await assert.rejects(service.create({ ...kit, palette: [...kit.palette, { name: 'GREEN', color: '#ff0000' }] }), /only once/, 'Color names are unique regardless of case.');
  await service.create(kit);
  assert.equal(await service.get(), null, 'Creating a kit does not silently activate it.');
  await service.setActive({ id: kit.id });
  assert.equal((await service.get())?.voice, 'Direct', 'The active read includes voice guidance.');
  const target = { documentId: exampleId, artboardId: exampleId, revision: 0, layerIds: [exampleId] };
  await assert.rejects(service.apply({ ...target, colorName: 'Missing' }), /not in/, 'Unknown brand tokens refuse before editing.');
  await service.apply({ ...target, colorName: null });
  assert.deepEqual(calls, [{ ...target, color: undefined, fontId: exampleId }], 'Explicitly omitting color leaves only the brand font.');
});

test('create refuses a used brand ID with different fields and returns the brand on an identical retry', async () => {
  const { service } = bindBrands({ brands: memoryBrandRepo(), requireLogo: async () => {}, requireFont: async () => {},
    canvas: { async apply() { throw new Error('unused'); } } });
  const kit = { id: exampleId, name: 'Test', voice: 'Direct', fonts: [], logos: [], palette: [{ name: 'Green', color: '#009900' }] };
  const created = await service.create(kit);
  assert.deepEqual(await service.create(kit), created);
  await assert.rejects(service.create({ ...kit, voice: 'Playful' }), { code: 'conflict' });
  await assert.rejects(service.create({ ...kit, logos: [crypto.randomUUID()] }), { code: 'conflict' });
  assert.deepEqual(await service.get({ id: exampleId }), created);
});
