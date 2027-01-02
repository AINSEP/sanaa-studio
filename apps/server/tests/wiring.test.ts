import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import { join, resolve } from 'node:path';
import { defineTool, empty, outcome, type Tool } from '@sanaa/contracts';
import { buildTools, registryDescriptors } from '../src/wiring.js';
import { fixtureCatalog } from '@sanaa/fonts/testing';
import { compose } from '../src/composition/index.js';

test('independent risk mutations stop registration', () => {
  const tool = defineTool({ id: 'test.write', description: 'Save a test record.', input: empty, risk: 'write', example: {}, run: () => true });
  assert.throws(() => buildTools([{ tools: [tool], derived: { 'test.write': 'read' } }]), 'Changing a derived risk fails the real wiring check.');
});

async function callExample(host: Awaited<ReturnType<typeof compose>>, tool: Tool) {
  const takesCredential = tool.id === 'secrets.add' || tool.id === 'secrets.replace';
  const signal = takesCredential ? AbortSignal.timeout(3000) : undefined;
  const result = host.dispatcher.call({ id: tool.id, input: tool.example }, 'agent', { signal });
  if (takesCredential) {
    await setImmediate();
    const [request] = host.secrets.entry.list();
    assert.ok(request, tool.id + ' publishes the private entry request.');
    // It fails with the tool call when the write does, and the call's outcome is what this test reads.
    void host.secrets.entry.supply(request.entryId, { value: 'catalog-fixture-value' }).catch(() => undefined);
  }
  return result;
}

test('every catalog tool returns a typed agent outcome or refusal', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-wiring-'));
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, fontCatalog: fixtureCatalog([]),
    connectorExchange: { send: async () => { throw new Error('Offline connector fixture.'); } }, connectors: {
    search: async () => ({ listings: [], nextCursor: null, dropped: 0, stale: false }),
    check: async () => ({ availableTools: 0 }),
  } });
  try {
    for (const tool of host.registry.values()) {
      const result = await callExample(host, tool);
      assert.equal(outcome.safeParse(result).success, true, tool.id + ' produces a boundary outcome.');
      if (!result.ok) assert.notEqual(result.code, 'incident', tool.id + ' does not crash on its catalog example.');
    }
    const descriptors = registryDescriptors(host.registry);
    assert.equal(descriptors.length, host.registry.size);
    assert.ok(descriptors.some(tool => tool.id === 'brand.get' && tool.risk === 'read' && tool.inputSchema));
    assert.ok(descriptors.some(tool => tool.id === 'chat.approval.respond'));
    const clearing = await host.dispatcher.call({ id: 'media.cache.clear', input: {} }, 'agent');
    assert.ok(!clearing.ok && clearing.code === 'approval_required');

  } finally {
    const listed = await host.dispatcher.call({ id: 'agent_plugins.list', input: {} }, 'owner');
    assert.ok(listed.ok);
    for (const { pluginId, archiveDigests } of listed.value as { pluginId: string; archiveDigests: string[] }[]) {
      const input = { pluginId, archiveDigests };
      const tool = 'agent_plugins.remove';
      await host.dispatcher.call({ id: tool, input }, 'owner');
      const card = host.approvals.list('owner').find(row => row.tool === tool && JSON.stringify(row.input).includes(pluginId));
      assert.ok(card);
      await host.approvals.respond({ id: card.id, approve: true }, 'owner');
      assert.ok((await host.dispatcher.call({ id: tool, input, approval: card.id }, 'owner')).ok);
    }
    await host.close();
    await rm(join(root), { recursive: true, force: true });
  }
});
