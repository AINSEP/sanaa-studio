import assert from 'node:assert/strict';
import test from 'node:test';
import { designDocuments, exampleId, figDocuments, type ModuleViewHost } from '@sanaa/contracts';
import { craftActions, isCraftPageAsset } from '../src/pages/craft-documents/hooks.js';

test('the FigCraft picker uses provenance for JSON and renamed native projects', () => {
  const fig = { engine: 'figcraft', formats: figDocuments };
  const design = { engine: 'designcraft', formats: designDocuments };
  const json = { mime: 'application/json', name: 'Example.json', provenance: null } as const;
  const authored = { ...json, provenance: { operation: 'fig.convert', sourceIds: [exampleId], params: { format: 'json' } } };
  const native: Parameters<typeof isCraftPageAsset>[0] = { mime: 'application/x-craft-project', name: 'Renamed',
    provenance: { operation: 'asset.import', sourceIds: [], params: { engine: 'figcraft', originalExtension: '.figcraft' } } };

  assert.equal(isCraftPageAsset(json, fig), false);
  assert.equal(isCraftPageAsset(authored, fig), true);
  assert.equal(isCraftPageAsset(authored, design), false);
  assert.equal(isCraftPageAsset(native, fig), true);
});

test('cancelling a Studio export calls its engine job tool with the active ID', async () => {
  const calls: { tool: string; input: unknown }[] = [];
  const host: ModuleViewHost = {
    t: key => key,
    invoke: async (tool, input) => { calls.push({ tool, input }); },
    read: async () => undefined,
    followJob: () => () => undefined,
  };
  await craftActions(host, 'figcraft').cancel(exampleId);
  await craftActions(host, 'designcraft').cancel(exampleId);
  assert.deepEqual(calls, [
    { tool: 'fig.job.cancel', input: { id: exampleId } },
    { tool: 'design.job.cancel', input: { id: exampleId } },
  ]);
});
