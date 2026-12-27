import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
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
