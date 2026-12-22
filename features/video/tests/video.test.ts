import assert from 'node:assert/strict';
import { exampleId, job, jobRequest } from '@sanaa/contracts';
import { bindVideo } from '../src/bind.js';
import { videoTools } from '../src/tools.js';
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

test('the transcode request accepts export presets and rejects unknown ones', () => {
  for (const preset of ['youtube-1080p', 'vertical-1080', 'square-1080'] as const) {
    assert.deepEqual(jobRequest.parse({ operation: 'transcode', assetId: exampleId, preset }),
      { operation: 'transcode', assetId: exampleId, preset });
  }
  assert.deepEqual(jobRequest.parse({ operation: 'transcode', assetId: exampleId }), { operation: 'transcode', assetId: exampleId });
  assert.equal(jobRequest.safeParse({ operation: 'transcode', assetId: exampleId, preset: 'tiktok-720p' }).success, false);
});

test('simultaneous job starts cannot pass the queue cap', async () => {
  const { runner } = await bindVideo({ jobs: createMemoryVideo(), media: fakeMedia, clock: () => 10, report: () => 'ERR' });
  try {
    const ids = Array.from({ length: 10 }, (_, index) => exampleId.slice(0, -1) + index);
    const starts = await Promise.allSettled(ids.map(id => runner.start({ id, request: { operation: 'probe', assetId: exampleId } })));
    assert.equal(starts.filter(start => start.status === 'fulfilled').length, 8);
  } finally { await runner.close(); }
});

test('a new job with an empty trim or negative render time is refused', async () => {
  const { runner } = await bindVideo({ jobs: createMemoryVideo(), media: fakeMedia, clock: () => 10, report: () => 'ERR' });
  const zero = { value: 0, rate: 30 };
  const segment = { kind: 'gap' as const, start: { value: -1, rate: 30 }, duration: { value: 30, rate: 30 } };
  const plan = { projectId: exampleId, revision: 0, preset: 'youtube' as never, fps: 30, duration: zero, video: [segment],
    audio: [], captions: [], burnCaptions: false };
  try {
    await assert.rejects(runner.start({ id: exampleId, request: { operation: 'trim', assetId: exampleId, startMs: 5, endMs: 5 } }), /trim end/);
    await assert.rejects(runner.start({ id: exampleId, request: { operation: 'render', plan } }), /negative/);
  } finally { await runner.close(); }
});

test('cancelling silence detection reaches the media engine', async () => {
  let seen: AbortSignal | undefined;
  const media = { ...fakeMedia, async silence(_: string, signal?: AbortSignal) { seen = signal; return { state: 'ok' as const, ranges: [] }; } };
  const deps = { jobs: createMemoryVideo(), media, clock: () => 10, report: () => 'ERR' };
  const { runner } = await bindVideo(deps);
  const cancel = new AbortController();
  try {
    const tool = videoTools(deps, runner).find(item => item.id === 'video.silence.detect')!;
    await tool.execute({ assetId: exampleId }, { signal: cancel.signal } as never);
    assert.equal(seen, cancel.signal);
  } finally { await runner.close(); }
});
