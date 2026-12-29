import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, type Job } from '@sanaa/contracts';
import { useVideo } from '../src/pages/video-model.js';
import { useTools } from '../src/shared/hooks.js';
import { createApi } from '../src/shared/api.js';
import { useVideoJobs } from '../src/shared/jobs.js';
import { runHook } from './run-hook.js';

const savedJob = (index: number): Job => ({
  id: '00000000-0000-4000-8000-' + index.toString().padStart(12, '0'),
  request: { operation: 'probe', assetId: exampleId },
  state: 'running', progress: 0, result: null, message: null, updatedAt: 1,
});

test('video jobs read every page once while stream updates change the running row', async t => {
  const first = Array.from({ length: 100 }, (_, index) => savedJob(index));
  const older = savedJob(100);
  const cursor = first.at(-1)!.id;
  const requested: unknown[] = [];
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const api = createApi(async (path, init) => {
    if (path === '/api/tools/call') {
      const request = JSON.parse(String(init?.body));
      requested.push(request);
      return Response.json({ ok: true, value: request.input.after ? [older] : first });
    }
    return new Response(new ReadableStream({ start(controller) { stream = controller; } }));
  });
  const session = { api, stamp: 0, refresh: () => assert.fail('Progress should not refresh the list') };
  const hook = runHook(() => useVideoJobs(session, older.id));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.deepEqual(hook.current.jobs, [...first, older]);
  const next = { ...older, progress: 0.5, updatedAt: 2 };
  stream.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(next) + '\n\n'));
  await hook.settle();
  assert.deepEqual(hook.current.current, next);
  assert.deepEqual(hook.current.jobs.at(-1), next);
  assert.deepEqual(requested, [
    { id: 'video.jobs.list', input: { limit: 100 } },
    { id: 'video.jobs.list', input: { limit: 100, after: cursor } },
  ]);
});

test('a delayed video start cannot take selection from a newer job', async t => {
  const first: Job = { ...savedJob(1), state: 'cancelled' };
  const second: Job = { ...savedJob(2), state: 'cancelled' };
  const starts: ((reply: Response) => void)[] = [];
  const api = createApi(async (_path, init) => {
    const { id } = JSON.parse(String(init?.body));
    if (id === 'video.probe') return new Promise<Response>(resolve => starts.push(resolve));
    const value = id === 'video.jobs.list' ? [first, second] : { items: [] };
    return Response.json({ ok: true, value });
  });
  const hook = runHook(() => useVideo(useTools(api)));
  t.after(() => hook.unmount());
  await hook.settle();

  const data = new FormData();
  data.set('assetId', exampleId);
  const earlier = hook.current.probe(data);
  const later = hook.current.probe(data);
  starts[1]!(Response.json({ ok: true, value: second }));
  await later;
  await hook.settle();
  assert.equal(hook.current.current?.id, second.id);
  starts[0]!(Response.json({ ok: true, value: first }));
  await earlier;
  await hook.settle();
  assert.equal(hook.current.current?.id, second.id);

  const pending = hook.current.probe(data);
  hook.current.select(first.id);
  starts[2]!(Response.json({ ok: true, value: second }));
  await pending;
  await hook.settle();
  assert.equal(hook.current.current?.id, first.id);
});
