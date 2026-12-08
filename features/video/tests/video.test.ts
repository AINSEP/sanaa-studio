import test from 'node:test';
import { createVideoRepo, migrations } from '../index.js';
import { createMemoryVideo, runVideoContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

test('video memory repository satisfies the job contract', () => runVideoContract(createMemoryVideo()));
test('video SQL repository satisfies the job contract', async () => {
  const db = await testDatabase(migrations);
  try { await runVideoContract(createVideoRepo(db.port)); }
  finally { db.close(); }
});
