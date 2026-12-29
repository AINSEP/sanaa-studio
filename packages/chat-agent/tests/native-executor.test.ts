import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createNativeExecutors } from '../src/native-executor.js';

const first = { env: { PATH: '/one' }, endpoint: 'http://127.0.0.1:1/mcp' };
const second = { env: { PATH: '/two' }, endpoint: 'http://127.0.0.1:1/mcp' };

test('an executor is in use from get on, and each hold on it ends once', async context => {
  const state = await mkdtemp(join(tmpdir(), 'sanaa-executors-'));
  const executors = createNativeExecutors({ state });
  context.after(async () => { await executors.close(); await rm(state, { recursive: true, force: true }); });
  // Kept means the same runtime answers the same environment again; a closed one is replaced.
  const waiting = await executors.get(first);
  const other = await executors.get(second);
  const again = await executors.get(first);
  assert.equal(again.native, waiting.native, 'A turn that has not bound yet keeps its executor open.');

  // A turn that fails before it binds releases; releasing twice does not take the other turn's hold.
  waiting.release();
  waiting.release();
  other.release();
  await executors.get(second).then(lease => lease.release());
  const still = await executors.get(first);
  assert.equal(still.native, waiting.native);

  await assert.rejects(still.bind({ runId: 'run', endpoint: first.endpoint, token: 'token', signal: new AbortController().signal, spawned() {} },
    async () => { throw new Error('The turn failed.'); }), /The turn failed/);
  still.release();
  again.release();
  (await executors.get(second)).release();
  const replaced = await executors.get(first);
  assert.notEqual(replaced.native, waiting.native, 'With no turn left, a replaced executor is closed.');
  replaced.release();
});

test('worker shutdown waits for a runtime already retiring after its last turn', async context => {
  const state = await mkdtemp(join(tmpdir(), 'sanaa-executors-'));
  const executors = createNativeExecutors({ state });
  let finishRetiring!: () => void;
  const mayFinish = new Promise<void>(resolve => { finishRetiring = resolve; });
  context.after(async () => {
    finishRetiring();
    await executors.close();
    await rm(state, { recursive: true, force: true });
  });
  const retiring = await executors.get(first);
  const current = await executors.get(second);
  let markRetiring!: () => void;
  let markDisposed!: () => void;
  const retiringStarted = new Promise<void>(resolve => { markRetiring = resolve; });
  const currentDisposed = new Promise<void>(resolve => { markDisposed = resolve; });
  const original = retiring.native.dispose.bind(retiring.native);
  context.mock.method(retiring.native, 'dispose', async (input: Parameters<typeof original>[0]) => {
    markRetiring();
    await mayFinish;
    await original(input);
  });
  const disposeCurrent = current.native.dispose.bind(current.native);
  context.mock.method(current.native, 'dispose', async (input: Parameters<typeof disposeCurrent>[0]) => {
    await disposeCurrent(input);
    markDisposed();
  });
  retiring.release();
  await retiringStarted;
  current.release();

  let closed = false;
  const shutdown = executors.close().then(() => { closed = true; });
  try {
    await currentDisposed;
    await setImmediate();
    assert.equal(closed, false, 'Worker shutdown must wait for the retiring runtime.');
  } finally {
    finishRetiring();
    await shutdown;
  }
});

test('the run lifecycle masks Studio credentials in CLI failure events', async context => {
  const state = await mkdtemp(join(tmpdir(), 'sanaa-executors-'));
  const executors = createNativeExecutors({ state });
  context.after(async () => { await executors.close(); await rm(state, { recursive: true, force: true }); });
  const token = 'fixture-bridge-value';
  const providerValue = 'fixture-provider-value';
  const lease = await executors.get({ ...first, env: { ...first.env, SERVICE_TOKEN: providerValue } });
  context.after(() => lease.release());
  const runId = 'fixture-run';
  await lease.bind({ runId, endpoint: first.endpoint, token, signal: new AbortController().signal, spawned() {} }, async () => {
    await lease.lifecycle.start({ contextRef: runId }, { runId, agentId: 'claude' });
    const messages: string[] = [];
    const stream = await lease.lifecycle.stream({ runId, onEvent(event) {
      if (event.kind === 'error') messages.push(event.payload.message);
    } });
    assert.equal(stream.kind, 'ok');
    try {
      const message = 'Fixture launch failed for ' + token + ' and ' + providerValue;
      await lease.lifecycle.emit({ runId, input: { event: 'error', data: { message } } });
      assert.equal(messages.length, 1);
      assert.match(messages[0]!, /^Fixture launch failed/);
      assert.ok(!messages[0]!.includes(token));
      assert.ok(!messages[0]!.includes(providerValue));
    } finally {
      stream.unsubscribe();
      await lease.lifecycle.finish({ runId, status: 'failed', code: 1, signal: null, resumable: false });
    }
  });
});
