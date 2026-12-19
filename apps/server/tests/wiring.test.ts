import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineTool, empty, outcome } from '@sanaa/contracts';
import { buildTools, registryDescriptors } from '../src/wiring.js';
import { fixtureCatalog } from '../../../features/fonts/testing/index.js';
import { compose } from '../src/composition/index.js';

test('independent risk mutations stop registration', () => {
  const tool = defineTool({ id: 'test.write', description: 'Save a test record.', input: empty, risk: 'write', example: {}, run: () => true });
  assert.throws(() => buildTools([{ tools: [tool], derived: { 'test.write': 'read' } }]), 'Changing a derived risk fails the real wiring check.');
});

test('every catalog tool returns a typed agent outcome or refusal', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-wiring-'));
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, fontCatalog: fixtureCatalog([]) });
  try {
    for (const tool of host.registry.values()) {
      const result = await host.dispatcher.call({ id: tool.id, input: tool.example }, 'agent');
      assert.equal(outcome.safeParse(result).success, true, tool.id + ' produces a boundary outcome.');
      if (!result.ok) assert.notEqual(result.code, 'incident', tool.id + ' does not crash on its catalog example.');
    }
    const descriptors = registryDescriptors(host.registry);
    assert.equal(descriptors.length, host.registry.size - 18, 'Owner-only tools, including the module lifecycle, engine download, settings and media cache clearing tools, stay out of the agent catalog.');
    assert.ok(!descriptors.some(tool => tool.id.startsWith('modules.') || tool.id.startsWith('studio.settings.')));
    assert.ok(descriptors.some(tool => tool.id === 'brand.get' && tool.risk === 'read' && tool.inputSchema));
    assert.ok(!descriptors.some(tool => tool.id === 'chat.approval.respond'));
    assert.ok(!descriptors.some(tool => tool.id === 'media.cache.clear'), 'Only the owner can clear the media cache.');
  } finally {
    await host.close();
    await rm(join(root), { recursive: true, force: true });
  }
});
