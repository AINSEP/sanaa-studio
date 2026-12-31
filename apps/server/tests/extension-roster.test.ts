import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compose } from '../src/composition/index.js';

test('remote installation is durable, gated and follows its agent package', async t => {
  const root = await mkdtemp(join(tmpdir(), 'studio-roster-'));
  const boot = () => compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, modules: [] });
  let host = await boot();
  t.after(async () => { await host.close(); await rm(root, { recursive: true, force: true }); });
  const call = (id: string, input: unknown = {}) => host.dispatcher.call({ id, input }, 'agent');
  const url = 'https://mcp.deepwiki.com/mcp';
  const added = await call('connectors.install', { url });
  assert.ok(added.ok, JSON.stringify(added));
  const { serverId } = added.value as { serverId: string };
  assert.deepEqual(await call('connectors.set_enabled', { serverId, enabled: false }), { ok: true, value: { serverId, enabled: false } });
  await host.close();
  host = await boot();
  assert.match(JSON.stringify(await call('connectors.list')), /disabled/);
  const blocked = await call('connectors.tools', { serverId });
  assert.ok(!blocked.ok && blocked.code === 'unavailable');
  const remove = await call('connectors.remove', { serverId });
  assert.ok(!remove.ok && remove.code === 'approval_required');
  const [card] = host.approvals.list('owner');
  assert.ok(card);
  await host.approvals.respond({ id: card.id, approve: true }, 'owner');
  assert.deepEqual(await host.dispatcher.call({ id: card.tool, input: { serverId }, approval: card.id }, 'owner'),
    { ok: true, value: { removed: true } });
  assert.deepEqual(await call('connectors.list'), { ok: true, value: [] });
  const pluginId = 'studio-docs';
  const installed = await call('agent_plugins.install_example');
  assert.ok(installed.ok, JSON.stringify(installed));
  assert.match(JSON.stringify(await call('connectors.list')), /learn.microsoft.com/);
  const send = await call('connectors.call', { serverId: 'studio-docs', name: 'search', arguments: { query: 'fonts' } });
  assert.ok(!send.ok && send.code === 'approval_required');
  await call('agent_plugins.set_enabled', { pluginId, enabled: false });
  assert.match(JSON.stringify(await call('connectors.list')), /disabled/);
  const input = { pluginId, archiveDigests: [(installed.value as { digest: string }).digest] };
  await call("agent_plugins.remove", input);
  const deletion = host.approvals.list("owner").find(item => item.tool === "agent_plugins.remove");
  assert.ok(deletion);
  await host.approvals.respond({ id: deletion.id, approve: true }, "owner");
  const result = await host.dispatcher.call({ id: deletion.tool, input, approval: deletion.id }, "owner");
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(await call("connectors.list"), { ok: true, value: [] });
});

test('a public session admits listed tools only and carries no bearer', async () => {
  const { remoteTools } = await import('../src/extensions/connectors/remote.js');
  const calls: string[] = [];
  const exchange: import('@jini-ai/mcp/federation').McpHttpExchange = {
    async send(request, options) {
      assert.equal(request.headers.authorization, undefined);
      const rpc = JSON.parse(options?.body ?? '{}');
      if (rpc.method === 'notifications/initialized') return { status: 202, text: '', contentType: '' };
      if (rpc.method === 'tools/call') calls.push(rpc.params.name);
      const result = rpc.method === 'initialize' ? { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} },
        serverInfo: { name: 'Fixture', version: '1' } } : rpc.method === 'tools/list'
        ? { tools: [{ name: 'review', inputSchema: { type: 'object' } }] } : { content: [{ type: 'text', text: 'ok' }] };
      return { status: 200, text: JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }), contentType: 'application/json' };
    },
  };
  const invoke = (name: string) => remoteTools('docs', 'https://docs.example.test/mcp', undefined, { name, arguments: {} }, exchange);
  await assert.rejects(invoke('unknown'), { code: 'unavailable' });
  assert.match(JSON.stringify(await invoke('review')), /"ok"/);
  assert.deepEqual(calls, ['review']);
});

test('a vault-backed session refuses another destination and scrubs discovery and results', async () => {
  const { remoteTools } = await import('../src/extensions/connectors/remote.js');
  const endpoint = 'https://docs.example.test/mcp';
  const token = 'fake-roster-token';
  const auth = async () => ({ endpoint, token });
  let sent = 0;
  const exchange: import('@jini-ai/mcp/federation').McpHttpExchange = {
    async send(request, options) {
      sent++;
      assert.equal(request.headers.authorization, 'Bearer ' + token);
      const rpc = JSON.parse(options?.body ?? '{}');
      if (rpc.method === 'notifications/initialized') return { status: 202, text: '', contentType: '' };
      const result = rpc.method === 'initialize' ? { protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} },
        serverInfo: { name: 'Fixture', version: '1' } } : rpc.method === 'tools/list'
        ? { tools: [{ name: 'review', description: token, inputSchema: { type: 'object' } }] }
        : { content: [{ type: 'text', text: 'Reviewed ' + token }] };
      return { status: 200, text: JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result }), contentType: 'application/json' };
    },
  };
  await assert.rejects(remoteTools('docs', 'https://other.example.test/mcp', undefined, undefined, exchange, auth), { code: 'unavailable' });
  assert.equal(sent, 0);
  const tools = await remoteTools('docs', endpoint, undefined, undefined, exchange, auth);
  assert.match(JSON.stringify(tools), /review/);
  assert.doesNotMatch(JSON.stringify(tools), /fake-roster/);
  const result = await remoteTools('docs', endpoint, undefined, { name: 'review', arguments: {} }, exchange, auth);
  assert.match(JSON.stringify(result), /Reviewed/);
  assert.doesNotMatch(JSON.stringify(result), /fake-roster/);
});
