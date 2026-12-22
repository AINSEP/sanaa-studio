import { deepEqual, equal, rejects } from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { ok, type Outcome } from '@sanaa/contracts';
import { deferred } from '../../../development/test-support/deferred.js';
import { jobEvents } from '../src/http/job-events.js';

const id = '00000000-0000-4000-8000-000000000001';
const running = { id, state: 'running' };

function transport(t: TestContext, writable = true) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const res = new ServerResponse(new IncomingMessage(new Socket()));
  const frames: string[] = [];
  t.mock.method(res, 'write', (chunk: string) => {
    frames.push(chunk);
    return writable;
  });
  const end = t.mock.method(res, 'end', () => {
    res.emit('finish');
    return res;
  });
  const destroy = t.mock.method(res, 'destroy', () => {
    res.emit('close');
    return res;
  });
  const advance = async (ms: number) => {
    t.mock.timers.tick(ms);
    await setImmediate();
  };
  return { res, frames, end, destroy, advance };
}

const frame = (value: unknown) => 'data: ' + JSON.stringify(value) + '\n\n';

test('a stalled job-event reader cannot grow the queue or trigger further polls', { timeout: 2000 }, async t => {
  const { res, frames, end, advance } = transport(t, false);
  let reads = 0;
  const stream = jobEvents(res, { id, get: async () => ok({ ...running, progress: ++reads }) });
  await setImmediate();
  for (let poll = 0; poll < 10; poll++) await advance(500);
  await stream;
  res.emit('drain');
  await advance(500);
  deepEqual(frames, [frame({ ...running, progress: 1 })]);
  equal(reads, 10);
  equal(end.mock.callCount(), 1);
});

test('a final job event waiting on drain is delivered exactly once', { timeout: 2000 }, async t => {
  const { res, frames, end, advance } = transport(t, false);
  const final = { id, state: 'completed', output: 'result' };
  let reads = 0;
  const stream = jobEvents(res, { id, get: async () => ok(++reads <= 2 ? running : final) });
  await setImmediate();
  await advance(500);
  await advance(500);
  deepEqual(frames, [frame(running)]);
  equal(end.mock.callCount(), 0);
  res.emit('drain');
  await stream;
  res.emit('drain');
  await advance(500);
  deepEqual(frames, [frame(running), frame(final)]);
  equal(reads, 3);
  equal(end.mock.callCount(), 1);
});

test('disconnect interrupts a pending initial job lookup and ignores a late result', { timeout: 2000 }, async t => {
  const { res, frames, end } = transport(t);
  const pending = deferred<Outcome>();
  const lookup = deferred<AbortSignal>();
  const stream = jobEvents(res, { id, get: (_, signal) => {
    lookup.resolve(signal);
    return pending.promise;
  } });
  const signal = await lookup.promise;
  res.emit('close');
  await stream;
  equal(signal.aborted, true);
  pending.resolve(ok(running));
  await setImmediate();
  equal(res.headersSent, false);
  deepEqual(frames, []);
  equal(end.mock.callCount(), 0);
});

test('the job-event deadline interrupts a pending initial lookup with a coded refusal', { timeout: 2000 }, async t => {
  const { res, destroy, advance } = transport(t);
  const lookup = deferred<AbortSignal>();
  const stream = jobEvents(res, { id, get: (_, signal) => {
    lookup.resolve(signal);
    return new Promise<Outcome>(() => {});
  } });
  const refusal = rejects(stream, { code: 'unavailable', message: 'Job lookup timed out. Try again.' });
  const signal = await lookup.promise;
  await advance(59_999);
  equal(signal.aborted, false);
  await advance(1);
  await refusal;
  equal(signal.aborted, true);
  equal(res.headersSent, false);
  equal(destroy.mock.callCount(), 0);
});

test('the job-event deadline interrupts a pending poll and closes the open response', { timeout: 2000 }, async t => {
  const { res, frames, destroy, advance } = transport(t);
  const poll = deferred<AbortSignal>();
  const pending = deferred<Outcome>();
  const stream = jobEvents(res, { id, get: (_, signal) => {
    if (!res.headersSent) return Promise.resolve(ok(running));
    poll.resolve(signal);
    return pending.promise;
  } });
  await setImmediate();
  await advance(500);
  const signal = await poll.promise;
  await advance(59_500);
  await stream;
  equal(signal.aborted, true);
  equal(destroy.mock.callCount(), 1);
  pending.resolve(ok({ id, state: 'completed' }));
  await setImmediate();
  deepEqual(frames, [frame(running)]);
});

test('time spent on the initial lookup counts toward the open stream lifetime', { timeout: 2000 }, async t => {
  const { res, frames, destroy, advance } = transport(t);
  const lookup = deferred<Outcome>();
  const stream = jobEvents(res, { id, get: () => lookup.promise });
  await advance(10_000);
  lookup.resolve(ok(running));
  await setImmediate();
  deepEqual(frames, [frame(running)]);
  await advance(49_999);
  equal(destroy.mock.callCount(), 0);
  await advance(1);
  await stream;
  equal(destroy.mock.callCount(), 1);
});

test('the job-event deadline closes a stalled response with a final event queued', { timeout: 2000 }, async t => {
  const { res, frames, destroy, advance } = transport(t, false);
  const stream = jobEvents(res, { id, get: async () => ok(res.headersSent ? { id, state: 'completed' } : running) });
  await setImmediate();
  await advance(500);
  await advance(59_500);
  await stream;
  res.emit('drain');
  deepEqual(frames, [frame(running)]);
  equal(destroy.mock.callCount(), 1);
});

test('disconnect aborts the job lookup already polling an open response', { timeout: 2000 }, async t => {
  const { res, frames, end, advance } = transport(t);
  const poll = deferred<AbortSignal>();
  const cancelled = deferred<unknown>();
  const stream = jobEvents(res, { id, get: (_, signal) => {
    if (!res.headersSent) return Promise.resolve(ok(running));
    poll.resolve(signal);
    return new Promise<Outcome>((_, reject) => signal.addEventListener('abort', () => {
      cancelled.resolve(signal.reason);
      reject(signal.reason);
    }, { once: true }));
  } });
  await setImmediate();
  await advance(500);
  const signal = await poll.promise;
  res.emit('close');
  await stream;
  equal(await cancelled.promise, signal.reason);
  equal(signal.aborted, true);
  deepEqual(frames, [frame(running)]);
  equal(end.mock.callCount(), 0);
});

test('a failed first lookup is returned as it is and opens no stream', { timeout: 2000 }, async t => {
  for (const failure of [
    { ok: false, code: 'not_found', message: 'Job not found.' },
    { ok: false, code: 'unavailable', message: 'This module was removed.' },
    { ok: false, code: 'invalid_input', message: 'Check these input fields: /id.' },
    { ok: false, code: 'incident', message: 'The requested action could not be completed.', errorId: 'ERR-fixture' },
  ] satisfies Outcome[]) {
    const { res, frames } = transport(t);
    deepEqual(await jobEvents(res, { id, get: async () => failure }), failure);
    equal(res.headersSent, false);
    deepEqual(frames, []);
    t.mock.timers.reset();
  }
});
