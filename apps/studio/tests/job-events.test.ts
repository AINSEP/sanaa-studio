import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { createApi } from '../src/shared/api.js';
import { jobFollower, streamJob } from '../src/shared/job-events.js';

const frame = (value: unknown) => 'data: ' + JSON.stringify(value) + '\n\n';

test('jobs reconnect after a live update and stop reading at the first terminal update', async () => {
  const queued = { state: 'queued', progress: 0 };
  const running = { state: 'running', progress: 40 };
  const done = { state: 'succeeded', progress: 100 };
  const responses = [frame(queued), frame(running) + frame(done) + frame({ state: 'failed' })];
  const signal = new AbortController().signal;
  const requests: unknown[] = [];
  const updates: unknown[] = [];
  const api = createApi(async (url, init) => {
    requests.push({ url, signal: init?.signal });
    return new Response(responses.shift());
  });
  const ended = await streamJob({ api, id: 'job/1', tool: 'demo.job.get&x', signal, onUpdate: value => updates.push(value) });
  assert.equal(ended, true);
  assert.deepEqual(updates, [queued, running, done]);
  const request = { url: '/api/job-events/job%2F1?tool=demo.job.get%26x', signal };
  assert.deepEqual(requests, [request, request]);
});

test('a refused job stream ends without publishing an update or reconnecting', async () => {
  const calls: unknown[] = [];
  const api = createApi(async url => {
    calls.push(url);
    return new Response(frame({ state: 'failed' }), { status: 403 });
  });
  const ended = await streamJob({ api, id: 'video', signal: new AbortController().signal,
    onUpdate: () => assert.fail('A refused stream cannot publish job state'),
  });
  assert.equal(ended, false);
  assert.deepEqual(calls, ['/api/job-events/video']);
});

test('unsubscribing during an update aborts the connection without refreshing', async () => {
  const disconnected = deferred<void>();
  const updates: unknown[] = [];
  const api = createApi(async (_url, init) => {
    await Promise.resolve();
    return new Response(new ReadableStream({
      start(controller) {
        init?.signal?.addEventListener('abort', () => {
          controller.error(new Error('Disconnected'));
          disconnected.resolve();
        });
        controller.enqueue(new TextEncoder().encode(frame({ state: 'running' })));
      },
    }));
  });
  let refreshes = 0;
  const stop = jobFollower(api, () => { refreshes++; })('demo.job.get', 'job', value => {
    updates.push(value);
    stop();
  });
  await disconnected.promise;
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(updates, [{ state: 'running' }]);
  assert.equal(refreshes, 0);
});

test('a dropped connection refreshes Studio so its regular reads can catch up', async () => {
  const refreshed = deferred<void>();
  const api = createApi(async () => { throw new Error('Connection dropped'); });
  const updates: unknown[] = [];
  jobFollower(api, refreshed.resolve)('demo.job.get', 'job', value => updates.push(value));
  await refreshed.promise;
  assert.deepEqual(updates, []);
});

test('a terminal response that arrives after unsubscribe cannot update or refresh Studio', async () => {
  const request = deferred<Response>();
  const api = createApi(() => request.promise);
  const updates: unknown[] = [];
  let refreshes = 0;
  const stop = jobFollower(api, () => { refreshes++; })('demo.job.get', 'job', value => updates.push(value));
  stop();
  request.resolve(new Response(frame({ state: 'succeeded' })));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.deepEqual(updates, []);
  assert.equal(refreshes, 0);
});

test('a subscribed module receives the terminal job then refreshes Studio exactly once', async () => {
  const refreshed = deferred<void>();
  const terminal = { state: 'succeeded', progress: 100 };
  const actions: unknown[] = [];
  const api = createApi(async () => new Response(frame(terminal)));
  jobFollower(api, () => { actions.push('refresh'); refreshed.resolve(); })('demo.job.get', 'job', update => actions.push(update));
  await refreshed.promise;
  assert.deepEqual(actions, [terminal, 'refresh']);
});
