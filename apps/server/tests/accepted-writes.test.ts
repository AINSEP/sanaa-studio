import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { defineTool, empty, type Tool } from '@sanaa/contracts';
import { deferred } from '../../../development/test-support/deferred.js';
import { createApprovals } from '../src/approvals.js';
import { createErrors } from '../src/errors.js';
import { clientSignal, json } from '../src/http/io.js';
import { closeServer } from '../src/lifecycle.js';
import { createDispatcher } from '../src/tool-operations.js';

const write = (id: string, run: (input: unknown, context: { signal?: AbortSignal }) => unknown, serialize = true) =>
  defineTool({ id, description: 'Save something.', input: empty, example: {}, risk: 'write', ...!serialize && { serialize }, run });

/** A server that runs the tool its path names, as the tool route does. */
async function studio(t: TestContext, tools: Tool[]) {
  const dispatcher = createDispatcher({ registry: new Map(tools.map(tool => [tool.id, tool])), errors: createErrors(), approvals: createApprovals(Date.now) });
  const server = createServer((req, res) => {
    void dispatcher.call({ id: req.url!.slice(1), input: {} }, 'owner', { signal: clientSignal(res) }).then(result => { if (!res.destroyed) json(res, result); });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const address = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/';
  return { server, dispatcher, call: (id: string) => fetch(address + id).then(reply => reply.json(), () => 'cut off') };
}

test('a write that is waiting its turn when Studio closes is still made', async t => {
  const started = deferred<void>();
  const finish = deferred<void>();
  const saved: string[] = [];
  const { server, dispatcher, call } = await studio(t, [
    write('fixture.first', async () => { started.resolve(); await finish.promise; saved.push('first'); return true; }),
    write('fixture.second', async () => { saved.push('second'); return true; }),
  ]);
  const first = call('fixture.first');
  await started.promise;
  const second = call('fixture.second');
  await once(server, 'request');
  const closing = closeServer(server, { writes: dispatcher.accepted, ms: 5_000 });
  // Long enough for a dropped connection to be noticed.
  setTimeout(finish.resolve, 50);
  await closing;
  assert.deepEqual(saved, ['first', 'second']);
  assert.deepEqual(await Promise.all([first, second]), [{ ok: true, value: true }, { ok: true, value: true }]);
});

test('closing waits only so long for a write, and not at all for work outside the write lane', async t => {
  const started = [deferred<void>(), deferred<void>()];
  const stuck = (at: number) => async (_input: unknown, { signal }: { signal?: AbortSignal }) => {
    started[at]!.resolve();
    await new Promise((_, reject) => { signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }); });
  };
  const own = await studio(t, [write('fixture.ask', stuck(0), false)]);
  const asked = own.call('fixture.ask');
  await started[0]!.promise;
  await closeServer(own.server, { writes: own.dispatcher.accepted, ms: 60_000 });
  const lane = await studio(t, [write('fixture.stuck', stuck(1))]);
  const held = lane.call('fixture.stuck');
  await started[1]!.promise;
  await closeServer(lane.server, { writes: lane.dispatcher.accepted, ms: 20 });
  assert.deepEqual(await Promise.all([asked, held]), ['cut off', 'cut off']);
});
