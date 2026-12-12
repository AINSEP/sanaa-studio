import assert from 'node:assert/strict';
import { exampleId, job } from '@sanaa/contracts';
import { bindVideo } from '../src/bind.js';
import { deferred } from '../../../development/test-support/deferred.js';
import test from 'node:test';
import { migrations } from '../index.js';
import { createVideoRepo } from '../src/adapters/sql/repo.js';
import { createMemoryVideo, fakeMedia, runVideoContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';

test('video memory repository satisfies the job contract', () => runVideoContract(createMemoryVideo()));
test('video SQL repository satisfies the job contract', async () => {
  const db = await testDatabase(migrations);
  try { await runVideoContract(createVideoRepo(db.port)); }
  finally { db.close(); }
});

test('failed video jobs persist the reference returned by the reporter', async () => {
  const jobs = createMemoryVideo();
  const reported = deferred<void>();
  const media = { ...fakeMedia, async run() { throw new Error('private codec detail'); } };
  const { runner } = await bindVideo({ jobs, media, clock: () => 10, report() {
    reported.resolve();
    return 'ERR-1234';
  } });
  try {
    await runner.start({ id: exampleId, request: { operation: 'probe', assetId: exampleId } });
    await reported.promise;
  } finally { await runner.close(); }
  const saved = job.parse(await jobs.get(exampleId));
  assert.equal(saved.state, 'failed');
  assert.equal(saved.errorId, 'ERR-1234');
  assert.doesNotMatch(saved.message ?? '', /private codec detail/);
});
