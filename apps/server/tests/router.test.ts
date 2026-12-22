import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get, request } from 'node:http';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import { defineTool, pageEventsPath, type Tool } from '@sanaa/contracts';
import { z } from 'zod';
import { createApprovals } from '../src/approvals.js';
import { createErrors } from '../src/errors.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';
import { createDispatcher } from '../src/tool-operations.js';

test('a request path that is not a URL is answered as a bad request', async t => {
  let address = '';
  let failure: unknown;
  // Only the error reporter is reached before the path is read.
  const host = { errors: createErrors() } as unknown as Parameters<typeof route>[0]['host'];
  const runtime = () => ({ access: localAccessPolicy, address, host, ownerSession: createOwnerSession(), mcpToken: '', studio: '' });
  const server = createServer((req, res) => {
    route(runtime(), req, res).catch(error => { failure = error; res.writeHead(599).end(); });
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  const [response] = await once(get({ host: '127.0.0.1', port: bound.port, path: '//[::1' }), 'response');
  assert.equal(failure, undefined);
  assert.equal(response.statusCode, 400);
  assert.deepEqual(JSON.parse(await text(response)), { ok: false, code: 'invalid_input', message: 'Send a valid request path.' });
});

function signal() {
  let resolve!: () => void, reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, failed) => { resolve = done; reject = failed; });
  return { promise, resolve, reject };
}

test('a tab closed before its page events are answered records no incident', async t => {
  let address = '';
  const reports: unknown[] = [];
  const observability = { ...createNoopObservabilityPort({}), reportError: (report: unknown) => { reports.push(report); return true; } };
  const host = { errors: createErrors({ observability }), settings: { localAccess: async () => 'open' } } as unknown as Parameters<typeof route>[0]['host'];
  const arrived = signal(), settled = signal();
  const server = createServer((req, res) => {
    route({ access: localAccessPolicy, address, host, ownerSession: createOwnerSession(), mcpToken: '', studio: '',
      pageEvents: () => arrived.resolve() }, req, res).then(settled.resolve, settled.reject);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  const client = request({ host: '127.0.0.1', port: bound.port, path: pageEventsPath, method: 'POST',
    headers: { 'content-type': 'application/json' } });
  client.on('error', () => undefined);
  client.end('[]');
  await arrived.promise;
  client.destroy();
  await settled.promise;
  assert.deepEqual(reports, []);
});

/** A server whose tool calls reach a real dispatcher holding one write tool, `slow.write`, which waits to be released. */
async function toolServer(t: test.TestContext) {
  let address = '';
  const started = signal(), release = signal(), second = signal();
  let calls = 0;
  const signals: AbortSignal[] = [];
  const slow = defineTool({ id: 'slow.write', risk: 'write', description: 'Waits.', input: z.strictObject({}), example: {},
    run: async (_input, context) => { signals.push(context.signal!); started.resolve(); await release.promise; return { done: true }; } });
  const errors = createErrors();
  const dispatcher = createDispatcher({ errors, approvals: createApprovals(Date.now), registry: new Map<string, Tool>([[slow.id, slow]]) });
  const counted = { call: (...input: Parameters<typeof dispatcher.call>) => {
    if (++calls === 2) second.resolve();
    return dispatcher.call(...input);
  } };
  const host = { errors, dispatcher: counted, settings: { localAccess: async () => 'open' } } as unknown as Parameters<typeof route>[0]['host'];
  const server = createServer((req, res) => {
    void route({ access: localAccessPolicy, address, host, ownerSession: createOwnerSession(), mcpToken: '', studio: '' }, req, res);
  });
  t.after(() => { release.resolve(); server.close(); server.closeAllConnections(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  const call = () => {
    const client = request({ host: '127.0.0.1', port: bound.port, path: '/api/tools/call', method: 'POST', headers: { 'content-type': 'application/json' } });
    client.on('error', () => undefined);
    client.end(JSON.stringify({ id: slow.id, input: {} }));
    return client;
  };
  return { server, call, started, release, signals, dispatcher, second };
}
const aborted = (stopped: AbortSignal) => stopped.aborted ? Promise.resolve() : once(stopped, 'abort');

test('a client that disconnects aborts its running call, and a queued call never runs', async t => {
  const { call, started, release, signals, dispatcher, server, second } = await toolServer(t);
  const first = call();
  await started.promise;
  const arrived = once(server, 'request');
  const waiting = call();
  const [, queued] = await arrived;
  await second.promise;
  const left = once(queued, 'close');
  waiting.destroy();
  await left;
  first.destroy();
  await aborted(signals[0]!);
  release.resolve();
  await dispatcher.idle();
  assert.equal(signals.length, 1);
});

test('an answered call is not aborted', async t => {
  const { call, release, signals } = await toolServer(t);
  release.resolve();
  const [response] = await once(call(), 'response');
  assert.equal(JSON.parse(await text(response)).ok, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(signals[0]?.aborted, false);
});

test('closing the server\'s connections on shutdown aborts a running call', async t => {
  const { call, started, signals, server } = await toolServer(t);
  call();
  await started.promise;
  server.closeAllConnections();
  await aborted(signals[0]!);
});
