import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';
import { jobFollower, streamJob } from '../src/shared/job-events.js';

const id = 'job-1';
const terminal = { id, state: 'succeeded' };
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
  let requests = 0;
  const api = createApi(async () => { requests++; return events(requests === 1 ? '{' : '{}'); });
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(streamJob({ api, id, signal: new AbortController().signal, onUpdate: noUpdate }), {
      code: 'invalid_input', message: 'Studio received an invalid job update. Refresh to check the job status.',
    });
    assert.equal(requests, attempt + 1);
  }
});

test('refreshes once and reports a coded failure when a module job disappears', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const initial = { id, state: 'queued', progress: null };
  const running = { ...initial, state: 'running', progress: 0.5 };
  for (const streamed of [false, true]) {
    const requests: string[] = [];
    let refreshed = 0;
    const updates: unknown[] = [];
    const api = createApi(async path => {
      requests.push(String(path));
      return requests.length === 1 && streamed ? events(JSON.stringify(running)) : new Response(null, { status: 404 });
    });
    const stop = jobFollower(api, () => { refreshed++; })('photo.job.get', initial, update => updates.push(update));
    await setImmediate();
    t.mock.timers.tick(250);
    await setImmediate();
    assert.deepEqual(updates, [...streamed ? [running] : [], {
      ...streamed ? running : initial,
      state: 'failed', code: 'not_found', message: 'This job is no longer available. Start a new job if needed.',
    }]);
    t.mock.timers.tick(30_000);
    await setImmediate();
    assert.deepEqual(requests, Array<string>(streamed ? 2 : 1).fill('/api/job-events/job-1?tool=photo.job.get'));
    assert.equal(refreshed, 1);
    stop();
  }
});
