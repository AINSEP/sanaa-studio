import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { migrations, type CatalogPackage } from '../index.js';
import { createFontRepo } from '../src/adapters/sql/repo.js';
import { fixtureCatalog, memoryFontRepo, memoryFontStorage, runFontCatalogContract, runFontRepoContract, runFontStorageContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

const bytes = await readFile(new URL('./fixtures/Abel-Regular.ttf', import.meta.url));
const notice = await readFile(new URL('./fixtures/OFL.txt', import.meta.url));
const abel: CatalogPackage = { family: { key: 'abel', name: 'Abel', license: 'OFL-1.1' }, files: [{ name: 'Abel-Regular.ttf', bytes }],
  notice: { name: 'OFL.txt', bytes: notice } };

test('fixture catalog conforms', () => runFontCatalogContract(fixtureCatalog([abel]), abel));
test('memory font storage conforms', () => runFontStorageContract(memoryFontStorage()));
test('memory font repository conforms', () => runFontRepoContract(memoryFontRepo()));
test('SQLite font repository conforms', async () => {
  const db = await testDatabase(migrations);
  try { await runFontRepoContract(createFontRepo(db.port)); } finally { db.close(); }
});
