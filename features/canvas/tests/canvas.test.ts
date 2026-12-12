import test from 'node:test';
import { migrations } from '../index.js';
import { createCanvasRepo } from '../src/adapters/sql/repo.js';
import { createMemoryCanvas, runCanvasContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

test('canvas memory repository satisfies the document contract', () => runCanvasContract(createMemoryCanvas()));
test('canvas SQL repository satisfies the document contract', async () => {
  const db = await testDatabase(migrations);
  try { await runCanvasContract(createCanvasRepo(db.port)); }
  finally { db.close(); }
});
