import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { createApi } from '../src/shared/api.js';
import { jobFollower, jobSubscription, newerJob, streamJob } from '../src/shared/job-events.js';

const id = 'job-1';
const terminal = { id, state: 'succeeded' };
const frame = (value: unknown) => 'data: ' + JSON.stringify(value) + '\n\n';
const events = (data: string) => new Response('data: ' + data + '\n\n', { headers: { 'content-type': 'text/event-stream' } });
const noUpdate = () => assert.fail('Unexpected job update');

test('stops quietly when the job event fetch is aborted', async () => {
  const abort = new AbortController();
  let requestSignal: AbortSignal | null | undefined;
  const api = createApi(async (_path, init) => {
    requestSignal = init?.signal;
    abort.abort();
    throw abort.signal.reason;
  });
  assert.equal(await streamJob({ api, id, signal: abort.signal, onUpdate: noUpdate }), false);
  assert.equal(requestSignal, abort.signal);
});

test('stops quietly and releases the reader when aborted during a body read', async () => {
  const abort = new AbortController();
  let cancelled = 0;
  const body = new ReadableStream<Uint8Array>({ cancel: () => { cancelled++; } });
  const api = createApi(async () => new Response(body));
  const following = streamJob({ api, id, signal: abort.signal, onUpdate: noUpdate });
  await setImmediate();
  assert.equal(body.locked, true);
  abort.abort();
  assert.equal(await following, false);
  assert.equal(cancelled, 1);
  assert.equal(body.locked, false);
});

test('backs off after fetch and body resets, then stops reconnecting after a terminal event', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reset = new TypeError('Network reset');
  const body = new ReadableStream<Uint8Array>({ pull: controller => controller.error(reset) });
  let requests = 0;
  const api = createApi(async () => {
    requests++;
    if (requests === 1) throw reset;
    if (requests === 2) return new Response(body);
    return events(JSON.stringify(terminal));
  });
  const updates: unknown[] = [];
  const following = streamJob({ api, id, signal: new AbortController().signal, onUpdate: update => updates.push(update) });
  for (const [wait, stillAt] of [[250, 1], [500, 2]] as const) {
    await setImmediate();
    t.mock.timers.tick(wait - 1);
    await setImmediate();
    assert.equal(requests, stillAt);
    t.mock.timers.tick(1);
  }
  assert.equal(await following, true);
  t.mock.timers.tick(30_000);
  await setImmediate();
  assert.equal(requests, 3);
  assert.deepEqual(updates, [terminal]);
  assert.equal(body.locked, false);
});

test('stops quietly when aborted during the reconnect delay', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const abort = new AbortController();
  let requests = 0;
  const api = createApi(async () => { requests++; return new Response(''); });
  const following = streamJob({ api, id, signal: abort.signal, onUpdate: noUpdate });
  await setImmediate();
  abort.abort();
  assert.equal(await following, false);
  t.mock.timers.tick(30_000);
  assert.equal(requests, 1);
});

test('surfaces malformed job events as coded failures without reconnecting', async () => {
  const requests: string[] = [];
  const frames = ['{', '{}', JSON.stringify({ ...terminal, id: 'other-job' })];
  const api = createApi(async path => {
    requests.push(String(path));
    return events(frames[requests.length - 1]!);
  });
  for (let attempt = 0; attempt < frames.length; attempt++) {
    await assert.rejects(streamJob({ api, id, signal: new AbortController().signal, onUpdate: noUpdate }), {
      code: 'invalid_input', message: 'Studio received an invalid job update. Refresh to check the job status.',
    });
    assert.deepEqual(requests, Array<string>(attempt + 1).fill('/api/job-events/job-1'));
  }
});

test('refreshes once and reports a coded failure when a module job disappears', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const initial = { id, state: 'queued', progress: null };
  const running = { ...initial, state: 'running', progress: 0.5 };
  for (const streamed of [false, true]) {
    const requests: string[] = [];
    const reads: unknown[] = [];
    let refreshed = 0;
    const updates: unknown[] = [];
    const api = createApi(async (path, init) => {
      if (path === '/api/tools/call') {
        reads.push(JSON.parse(String(init?.body)));
        return Response.json({ ok: false, code: 'not_found', message: 'Job not found.' });
      }
      requests.push(String(path));
      return requests.length === 1 && streamed ? events(JSON.stringify(running)) : new Response(null, { status: 404 });
    });
    const errors: unknown[] = [];
    const stop = jobFollower(api, () => { refreshed++; })('photo.job.get', initial, update => updates.push(update), error => errors.push(error));
    await setImmediate();
    t.mock.timers.tick(250);
    await setImmediate();
    assert.deepEqual(updates, streamed ? [running] : []);
    assert.deepEqual(errors, [{
      kind: 'unavailable', code: 'not_found', message: 'This job is no longer available. Start a new job if needed.',
    }]);
    t.mock.timers.tick(30_000);
    await setImmediate();
    assert.deepEqual(requests, Array<string>(streamed ? 2 : 1).fill('/api/job-events/job-1?tool=photo.job.get'));
    assert.deepEqual(reads, []);
    assert.equal(refreshed, 1);
    stop();
  }
});

test('jobs reconnect after a live update and stop reading at the first terminal update', async () => {
  const jobId = 'job/1';
  const queued = { id: jobId, state: 'queued', progress: 0 };
  const running = { id: jobId, state: 'running', progress: 40 };
  const done = { id: jobId, state: 'succeeded', progress: 100 };
  const responses = [frame(queued), frame(running) + frame(done) + frame({ id: jobId, state: 'failed' })];
  const signal = new AbortController().signal;
  const requests: unknown[] = [];
  const updates: unknown[] = [];
  const api = createApi(async (url, init) => {
    requests.push({ url, signal: init?.signal });
    return new Response(responses.shift());
  });
  const ended = await streamJob({ api, id: jobId, tool: 'demo.job.get&x', signal, onUpdate: value => updates.push(value) });
  assert.equal(ended, true);
  assert.deepEqual(updates, [queued, running, done]);
  const request = { url: '/api/job-events/job%2F1?tool=demo.job.get%26x', signal };
  assert.deepEqual(requests, [request, request]);
});

test('a refused job stream rejects without publishing an update or reconnecting', async () => {
  const calls: unknown[] = [];
  const api = createApi(async url => {
    calls.push(url);
    return new Response(frame({ id, state: 'failed' }), { status: 403 });
  });
  await assert.rejects(streamJob({ api, id: 'video', signal: new AbortController().signal, onUpdate: noUpdate }), {
    code: 'unavailable', message: 'Studio could not open job updates. Refresh to check the job status.',
  });
  assert.deepEqual(calls, ['/api/job-events/video']);
});

test('unsubscribing during an update aborts the connection without refreshing', async () => {
  const disconnected = deferred<void>();
  const running = { id, state: 'running' };
  const updates: unknown[] = [];
  const api = createApi(async (_url, init) => {
    await Promise.resolve();
    return new Response(new ReadableStream({
      start(controller) {
        init?.signal?.addEventListener('abort', () => {
          controller.error(new Error('Disconnected'));
          disconnected.resolve();
        });
        controller.enqueue(new TextEncoder().encode(frame(running)));
      },
    }));
  });
  let refreshes = 0;
  const stop = jobFollower(api, () => { refreshes++; })('demo.job.get', id, value => {
    updates.push(value);
    stop();
  });
  await disconnected.promise;
  await setImmediate();
  assert.deepEqual(updates, [running]);
  assert.equal(refreshes, 0);
});

test('a module job follower reconnects after a dropped connection and refreshes only when the job ends', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let requests = 0;
  const reads: unknown[] = [];
  const api = createApi(async (path, init) => {
    if (path === '/api/tools/call') {
      reads.push(JSON.parse(String(init?.body)));
      throw new Error('Status read also disconnected');
    }
    if (++requests === 1) throw new Error('Connection dropped');
    return events(JSON.stringify(terminal));
  });
  const actions: unknown[] = [];
  const stop = jobFollower(api, () => { actions.push('refresh'); })('demo.job.get', id, update => actions.push(update));
  await setImmediate();
  assert.deepEqual(actions, []);
  t.mock.timers.tick(250);
  await setImmediate();
  assert.equal(requests, 2);
  assert.deepEqual(reads, []);
  assert.deepEqual(actions, [terminal, 'refresh']);
  stop();
});

test('a terminal response that arrives after unsubscribe cannot update or refresh Studio', async () => {
  const request = deferred<Response>();
  const api = createApi(() => request.promise);
  const updates: unknown[] = [];
  let refreshes = 0;
  const stop = jobFollower(api, () => { refreshes++; })('demo.job.get', id, value => updates.push(value));
  stop();
  request.resolve(events(JSON.stringify(terminal)));
  await setImmediate();
  assert.deepEqual(updates, []);
  assert.equal(refreshes, 0);
});

test('a subscribed module receives the terminal job then refreshes Studio exactly once', async () => {
  const refreshed = deferred<void>();
  const finished = { ...terminal, progress: 100 };
  const actions: unknown[] = [];
  const api = createApi(async () => events(JSON.stringify(finished)));
  jobFollower(api, () => { actions.push('refresh'); refreshed.resolve(); })('demo.job.get', id, update => actions.push(update));
  await refreshed.promise;
  assert.deepEqual(actions, [finished, 'refresh']);
});

test('the first event on reconnect can finish a video job', async () => {
  const running = { id, state: 'running', progress: 0.8, updatedAt: 10 };
  const finished = { ...terminal, updatedAt: 11 };
  const actions: unknown[] = [];
  const refreshed = deferred<void>();
  const api = createApi(async path => {
    actions.push(path);
    return events(JSON.stringify(actions.length === 1 ? running : finished));
  });
  jobFollower(api, () => { actions.push('refresh'); refreshed.resolve(); })('', id, update => actions.push(update));
  await refreshed.promise;
  assert.deepEqual(actions, ['/api/job-events/job-1', running, '/api/job-events/job-1', finished, 'refresh']);
});

test('job state keeps newer progress and terminal answers across reads', () => {
  const running = { id, state: 'running', progress: 0.8, updatedAt: 10 };
  const finished = { ...terminal, progress: 1, updatedAt: 11 };
  assert.equal(newerJob(running, { ...running, updatedAt: 9 }), running);
  assert.equal(newerJob(running, { ...running, progress: 0.4 }), running);
  assert.equal(newerJob(running, { ...finished, updatedAt: 9 }), running);
  assert.equal(newerJob(running, finished), finished);
  assert.equal(newerJob(finished, { ...running, updatedAt: 12 }), finished);
});

test('a paused job subscription resumes with the last accepted snapshot', () => {
  const running = { id, state: 'running', progress: 0.8 };
  const seeds: unknown[] = [];
  let stopped = 0;
  const show = jobSubscription((_tool, seed, onUpdate) => {
    seeds.push(seed);
    onUpdate(running);
    return () => { stopped++; };
  }, ['video.job.get', id, () => undefined]);
  show(true);
  show(false);
  show(true);
  show(false);
  assert.deepEqual(seeds, [id, running]);
  assert.equal(stopped, 2);
});

test('keeps a module job running through temporary HTTP failures and caps reconnect delays', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const statuses = [503, 429, 500, 502, 504, 429, 503, 500, 503, 429];
  const delays = [250, 500, 1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000];
  let requests = 0;
  const actions: unknown[] = [];
  const api = createApi(async () => {
    const status = statuses[requests++];
    return status ? new Response(null, { status }) : events(JSON.stringify(terminal));
  });
  const stop = jobFollower(api, () => { actions.push('refresh'); })('demo.job.get', { id, state: 'running' }, update => actions.push(update));
  for (const [index, delay] of delays.entries()) {
    await setImmediate();
    t.mock.timers.tick(delay - 1);
    await setImmediate();
    assert.equal(requests, index + 1);
    assert.deepEqual(actions, []);
    t.mock.timers.tick(1);
  }
  await setImmediate();
  assert.equal(requests, statuses.length + 1);
  assert.deepEqual(actions, [terminal, 'refresh']);
  stop();
});

test('a refused stream keeps the last job state until status confirms the failure', async () => {
  const updates: unknown[] = [];
  let refreshes = 0;
  const status = deferred<Response>();
  const reads: unknown[] = [];
  const api = createApi(async (path, init) => {
    if (path !== '/api/tools/call') return new Response(null, { status: 403 });
    reads.push(JSON.parse(String(init?.body)));
    return status.promise;
  });
  const stop = jobFollower(api, () => { refreshes++; })('demo.job.get', { id, state: 'running' }, update => updates.push(update));
  await setImmediate();
  assert.deepEqual(updates, []);
  assert.deepEqual(reads, [{ id: 'demo.job.get', input: { id } }]);
  status.resolve(Response.json({ ok: true, value: { id, state: 'failed', message: 'The job failed.' } }));
  await setImmediate();
  assert.deepEqual(updates, [{ id, state: 'failed', message: 'The job failed.' }]);
  assert.equal(refreshes, 1);
  stop();
});

test('followers share one stream and replay its latest snapshot until the last follower leaves', async () => {
  const running = { id, state: 'running' };
  const requests: AbortSignal[] = [];
  const api = createApi(async (_path, init) => {
    requests.push(init?.signal as AbortSignal);
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(frame(running)));
      },
    }));
  });
  const first: unknown[] = [];
  const second: unknown[] = [];
  const stopFirst = jobFollower(api, noUpdate)('demo.job.get', id, value => first.push(value));
  await setImmediate();
  const stopSecond = jobFollower(api, noUpdate)('demo.job.get', id, value => second.push(value));
  assert.deepEqual(first, [running]);
  assert.deepEqual(second, [running]);
  assert.equal(requests.length, 1);
  stopFirst();
  assert.equal(requests[0]?.aborted, false);
  stopSecond();
  assert.equal(requests[0]?.aborted, true);
});

test('a new follower shares a resumed stream after the status tool reports a running job', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const running = { id, state: 'running' };
  const updated = { ...running, progress: 0.8 };
  let requests = 0;
  const api = createApi(async path => {
    if (path === '/api/tools/call') return Response.json({ ok: true, value: running });
    requests++;
    if (requests === 1) return events(JSON.stringify(running));
    if (requests === 2) return new Response(null, { status: 403 });
    return events(JSON.stringify(updated));
  });
  const updates: unknown[] = [];
  const follow = jobFollower(api, () => undefined);
  const first = follow('demo.job.get', id, value => updates.push(value));
  await setImmediate();
  t.mock.timers.tick(250);
  await setImmediate();
  const recent: unknown[] = [];
  const second = follow('demo.job.get', id, value => recent.push(value));
  assert.deepEqual(recent, [updated]);
  await setImmediate();
  first();
  second();
  assert.equal(requests, 3);
  assert.deepEqual(updates, [running, running, updated]);
  assert.deepEqual(recent, [updated]);
});

test('a malformed video stream checks status once and reports when updates still fail', async () => {
  const reads: unknown[] = [];
  let streams = 0;
  const api = createApi(async (path, init) => {
    if (path !== '/api/tools/call') { streams++; return events('{'); }
    reads.push(JSON.parse(String(init?.body)));
    return Response.json({ ok: true, value: { id, state: 'running', progress: 0.6 } });
  });
  const finished = deferred<void>();
  const updates: unknown[] = [];
  const errors: unknown[] = [];
  const stop = jobFollower(api, finished.resolve)('', { id, state: 'running' }, value => updates.push(value), error => errors.push(error));
  await finished.promise;
  assert.deepEqual(reads, [{ id: 'video.job.get', input: { id } }]);
  assert.equal(streams, 2);
  assert.deepEqual(updates, [
    { id, state: 'running', progress: 0.6 },
  ]);
  assert.deepEqual(errors, [
    { kind: 'unavailable', code: 'invalid_input',
      message: 'Studio received an invalid job update. Refresh to check the job status.' },
  ]);
  stop();
});

import { runHook } from './run-hook.js';
import { useFollowJob } from '../src/shared/job-follower.js';

test('retrying monitoring accepts progress and completion without restarting work', async t => {
  const updates: unknown[] = [];
  const requests: string[] = [];
  const running = { id, state: 'running', progress: 0.7 };
  const follow = jobFollower(createApi(async path => {
    requests.push(String(path));
    if (requests.length === 1) return new Response(null, { status: 404 });
    return new Response(frame(running) + frame(terminal));
  }), () => {});
  const hook = runHook(() => useFollowJob({ follow, id, tool: 'demo.job.get', seed: { id, state: 'running' },
    onUpdate: update => updates.push(update) }));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.deepEqual(updates, []);
  assert.equal(hook.current?.kind, 'unavailable');
  hook.current.retry();
  await hook.settle();
  assert.deepEqual(updates, [running, terminal]);
  assert.equal(hook.current, undefined);
  const stream = '/api/job-events/job-1?tool=demo.job.get';
  assert.deepEqual(requests, [stream, stream]);
});
