import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { text } from 'node:stream/consumers';
import test, { type TestContext } from 'node:test';
import { createNoopObservabilityPort } from '@jini-ai/core/contracts/observability';
import { builtinRoutes, createRouteTable, Refusal } from '@sanaa/contracts';
import { createErrors } from '../src/errors.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

type Seen = { path: string; routePattern?: string };

/** Serves the real router and returns, for each address, the label the trace was given. */
async function labels(t: TestContext) {
  const seen: Seen[] = [];
  const observability = { ...createNoopObservabilityPort({}), trackRequest: ({ path }: { path: string }) => {
    const entry: Seen = { path };
    seen.push(entry);
    return { requestId: 'r', end: ({ routePattern }: { routePattern: string }) => { entry.routePattern = routePattern; } };
  } };
  const host = { errors: createErrors({ observability }), settings: { localAccess: async () => 'open' },
    routes: { table: () => createRouteTable([...builtinRoutes]) },
    chat: { authorized: () => ({ assistant: { agentId: 'external-driver' } }) },
    library: { available: async () => { throw new Refusal('not_found', 'No asset.'); } },
  } as unknown as Parameters<typeof route>[0]['host'];
  let address = '';
  const server = createServer((req, res) => {
    void route({ access: localAccessPolicy, address, host, ownerSession: createOwnerSession(), mcpToken: '', studio: '' }, req, res);
  });
  t.after(() => { server.close(); server.closeAllConnections(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  return async function label(path: string, headers: Record<string, string> = {}) {
    const client = request({ host: '127.0.0.1', port: bound.port, path, headers });
    client.end();
    const [response] = await once(client, 'response');
    await text(response);
    const entry = seen.at(-1)!;
    assert.equal(entry.path, 'unmatched');
    return entry.routePattern;
  };
}

const first = '11111111-1111-4111-8111-111111111111', second = '22222222-2222-4222-8222-222222222222';

test('addresses that differ only in their id share one label, and no label carries the id', async t => {
  const label = await labels(t);
  const pairs: [string, string][] = [['/api/assets/', '/api/assets/:id'], ['/canvas/', '/canvas/:slug'], ['/modules/photo-tools/', '/modules/:module/:page']];
  for (const [prefix, pattern] of pairs) {
    assert.equal(await label(prefix + first), pattern);
    assert.equal(await label(prefix + second + '?token=' + first), pattern);
  }
  assert.equal(await label('/api/health'), '/api/health');
});

test('an address that matches nothing gets one fixed label', async t => {
  const label = await labels(t);
  for (const path of ['/api/nothing/' + first, '/nothing/' + second, '/secret-file.txt']) assert.equal(await label(path), 'unmatched');
});

test('the external driver routes are recorded under their own patterns', async t => {
  const label = await labels(t);
  // A tool ID that cannot be decoded is refused after the route matched, so no command surface is needed.
  assert.equal(await label('/api/tools/%zz', { authorization: 'Bearer token' }), '/api/tools/:id');
});
