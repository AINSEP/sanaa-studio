import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, get, request } from 'node:http';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import { pageEventsPath } from '@sanaa/contracts';
import { createErrors } from '../src/errors.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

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
