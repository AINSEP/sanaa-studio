import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { defineTool, empty, outcome } from '@sanaa/contracts';
import { buildTools } from '../src/wiring.js';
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
    const brandHits = host.catalog.search({ query: 'active brand voice', limit: 8 });
    assert.ok(brandHits.some(hit => hit.id === 'brand.get'), 'The active brand is discoverable by voice and tone prompts.');
    const hits = host.catalog.search({ query: 'find footage', limit: 5 });
    assert.ok(hits.some(hit => hit.id === 'library.find'), 'The search vocabulary surfaces the asset locator.');
  } finally {
    await host.close();
    await rm(join(root), { recursive: true, force: true });
  }
});
