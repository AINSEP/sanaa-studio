import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { McpHttpExchange } from '@jini-ai/mcp/federation';
import { openSecrets } from '../src/adapters/sql/secrets/vault.js';
import { connectorEndpoint, openConnectors } from '../src/extensions/connectors/jini.js';

const endpoint = 'https://connector.example.test/mcp';

test('connector discovery validates each registry row and does not expose header values', async () => {
  const connectors = openConnectors(async () => { throw new Error('Search does not use the vault.'); }, {
    registryFetch: async ({ url }) => {
      assert.equal(new URL(url).searchParams.get('search'), 'drafts');
      return Response.json({ servers: [
        { server: { name: 'test.example/drafts', version: '1.0.0',
          remotes: [{ type: 'streamable-http', url: endpoint, headers: [{ name: 'Authorization', value: 'hidden' }] }] } },
        { server: { name: 'test.example/incomplete' } },
      ], metadata: { nextCursor: 'next' } });
    },
    exchange: { send: async () => { throw new Error('Search does not contact a connector.'); } },
  });
  assert.deepEqual(await connectors.search({ search: 'drafts' }), { listings: [
    { id: 'test.example/drafts', title: 'drafts', description: '', transport: 'remote', endpoint, verifiedPublisher: false },
  ], nextCursor: 'next', dropped: 1, stale: false });
});

test('connector checks use the current vault value only at its bound endpoint', async t => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-connectors-'));
  const vault = await openSecrets(root);
  t.after(async () => { vault.close(); await rm(root, { recursive: true, force: true }); });
  const { id, revision } = await vault.add({ label: 'Connector', value: 'initial-fixture-key', endpoint: connectorEndpoint(endpoint) });
  const seen = new Set<string>();
  const exchange: McpHttpExchange = {
    async send(request, options) {
      assert.equal(request.url, endpoint);
      assert.ok(request.headers.authorization);
      seen.add(request.headers.authorization);
      const rpc = JSON.parse(options?.body ?? '{}') as { method: string; id?: number; params?: { protocolVersion: string } };
      if (rpc.method === 'notifications/initialized') return { status: 202, text: '', contentType: '' };
      const result = rpc.method === 'initialize' ? {
        protocolVersion: rpc.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'Fixture', version: '1' },
      } : { tools: [{ name: 'review', description: request.headers.authorization, inputSchema: { type: 'object' } }] };
      assert.ok(rpc.method === 'initialize' || rpc.method === 'tools/list');
      return { status: 200, text: JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }), contentType: 'application/json' };
    },
  };
  const connectors = openConnectors(vault.connectorCredential, {
    registryFetch: async () => { throw new Error('Checking does not contact the registry.'); }, exchange,
  });
  assert.deepEqual(await connectors.check(id), { availableTools: 1 });
  assert.deepEqual([...seen], ['Bearer initial-fixture-key']);
  const replacement = await vault.replace({ id, revision, value: 'replaced-fixture-key' });
  seen.clear();
  assert.deepEqual(await connectors.check(id), { availableTools: 1 });
  assert.deepEqual([...seen], ['Bearer replaced-fixture-key']);
  assert.ok(await vault.remove(replacement));
  seen.clear();
  await assert.rejects(connectors.check(id), { code: 'not_found' });
  assert.equal(seen.size, 0);
});
