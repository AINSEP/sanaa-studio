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
  const { service } = await bindVideo({ jobs, media, clock: () => 10, report() {
    reported.resolve();
    return 'ERR-1234';
  } });
  try {
    await service.start({ id: exampleId, request: { operation: 'probe', assetId: exampleId } });
    await reported.promise;
  } finally { await service.close(); }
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

test('simultaneous job starts all join the queue, a ninth and later included', async () => {
  const { service } = await bindVideo({ jobs: createMemoryVideo(), media: fakeMedia, clock: () => 10, report: () => 'ERR' });
  try {
    const ids = Array.from({ length: 20 }, (_, index) => exampleId.slice(0, -2) + String(index).padStart(2, '0'));
    const starts = await Promise.allSettled(ids.map(id => service.start({ id, request: { operation: 'probe', assetId: exampleId } })));
    assert.equal(starts.filter(start => start.status === 'fulfilled').length, 20);
  } finally { await service.close(); }
});

test('a new job with an empty trim or negative render time is refused', async () => {
  const { service } = await bindVideo({ jobs: createMemoryVideo(), media: fakeMedia, clock: () => 10, report: () => 'ERR' });
  const zero = { value: 0, rate: 30 };
  const segment = { kind: 'gap' as const, start: { value: -1, rate: 30 }, duration: { value: 30, rate: 30 } };
  const plan = { projectId: exampleId, revision: 0, preset: 'youtube' as never, fps: 30, duration: zero, video: [segment],
    audio: [], captions: [], burnCaptions: false };
  try {
    await assert.rejects(service.start({ id: exampleId, request: { operation: 'trim', assetId: exampleId, startMs: 5, endMs: 5 } }), /trim end/);
    await assert.rejects(service.start({ id: exampleId, request: { operation: 'render', plan } }), /negative/);
  } finally { await service.close(); }
});

test('cancelling silence detection reaches the media engine', async () => {
  let seen: AbortSignal | undefined;
  const media = { ...fakeMedia, async silence(_: string, signal?: AbortSignal) { seen = signal; return { state: 'ok' as const, ranges: [] }; } };
  const deps = { jobs: createMemoryVideo(), media, clock: () => 10, report: () => 'ERR' };
  const { service } = await bindVideo(deps);
  const cancel = new AbortController();
  try {
    const tool = videoTools(service).find(item => item.id === 'video.silence.detect')!;
    await tool.execute({ assetId: exampleId }, { signal: cancel.signal } as never);
    assert.equal(seen, cancel.signal);
  } finally { await service.close(); }
});

test('listing jobs reads the store once and reports live progress', async () => {
  const stored = createMemoryVideo();
  let gets = 0;
  const jobs = { ...stored, get: (id: string) => { gets += 1; return stored.get(id); } };
  const reached = deferred<void>();
  const media = { ...fakeMedia, run: (...input: Parameters<typeof fakeMedia.run>) => {
    const done = fakeMedia.run(...input);
    reached.resolve();
    return done;
  } };
  const { service, tools } = await bindVideo({ jobs, media, clock: () => 10, report: () => 'ERR' });
  try {
    await service.start({ id: exampleId, request: { operation: 'probe', assetId: exampleId } });
    await reached.promise;
    gets = 0;
    const list = tools.find(item => item.id === 'video.jobs.list')!;
    const rows = job.array().parse(await list.execute({}, { caller: 'owner' }));
    assert.deepEqual(rows.map(row => [row.state, row.progress]), [['running', 0.5]]);
    assert.equal(gets, 0);
  } finally { await service.close(); }
});

test('cancellation cannot interrupt a result that is already being saved', { timeout: 5000 }, async () => {
  const db = await testDatabase(migrations);
  const committing = deferred<void>();
  const finish = deferred<void>();
  const jobs = createVideoRepo(db.port);
  const result = { probe: { width: 32, height: 24 } };
  const media: typeof fakeMedia = { ...fakeMedia,
    async run(_, { signal }, options) {
      options?.committing();
      committing.resolve();
      await finish.promise;
      signal.throwIfAborted();
      return result;
    } };
  const { service } = await bindVideo({ jobs, media, clock: () => 10, report: () => 'ERR' });
  try {
    try {
      await service.start({ id: exampleId, request: { operation: 'probe', assetId: exampleId } });
      await committing.promise;
      assert.equal((await service.cancel(exampleId)).state, 'running');
    } finally {
      finish.resolve();
      await service.close();
    }
    const saved = job.parse(await jobs.get(exampleId));
    assert.equal(saved.state, 'succeeded');
    assert.deepEqual(saved.result, result);
    assert.deepEqual(await service.cancel(exampleId), saved);
  } finally { db.close(); }
});

test('restart records each interrupted video job as failed just once', async () => {
  const jobs = createMemoryVideo();
  const request = { operation: 'probe', assetId: exampleId } as const;
  const running = exampleId.slice(0, -2) + '42';
  const row = { request, progress: null, result: null, message: null, updatedAt: 5 };
  await jobs.insert({ ...row, id: exampleId, state: 'queued' });
  await jobs.insert({ ...row, id: running, state: 'running' });
  const records: unknown[] = [];
  const deps = { jobs, media: fakeMedia, clock: () => 10, report: () => 'ERR', recordJob: (event: unknown) => records.push(event) };
  for (let restart = 0; restart < 2; restart++) await (await bindVideo(deps)).service.close();
  const failed = { state: 'failed', endedAt: 10, code: 'interrupted' };
  assert.deepEqual(records, [
    { ...failed, id: exampleId, enqueuedAt: 5 },
    { ...failed, id: running, enqueuedAt: null, startedAt: 5 },
  ]);
});
