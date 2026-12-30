import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineArtifact, exampleId, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import {
  anyCommandInput, exportInput, generateInput, inspectInput,
  texturecraftEngineArtifact, texturecraftManifest, textureToolContracts,
} from '../index.js';
import { readCatalog } from '../testing/index.js';

const target = { id: exampleId, assetId: '00000000-0000-4000-8000-000000000002' };

function stepInput(command: string, params: Record<string, unknown>) {
  return { ...target, steps: [{ command, params }] };
}

test('the pinned catalog has a unique, sorted row per command', () => {
  const catalog = readCatalog();
  const ids = catalog.commands.map(row => row.id);
  assert.equal(catalog.version, texturecraftEngineArtifact.version);
  assert.equal(ids.length, 257);
  assert.deepEqual(ids, [...new Set(ids)].sort());
});

test('the manifest, artifact and typed contracts agree with the catalog', () => {
  const ids = new Set(readCatalog().commands.map(row => row.id));
  assert.equal(moduleManifest.parse(texturecraftManifest).toolNamespace, 'texture');
  assert.equal(engineArtifact.parse(texturecraftEngineArtifact).id, texturecraftManifest.id);
  assert.deepEqual(texturecraftManifest.tools, [...Object.keys(textureToolContracts), 'texture.job.get', 'texture.job.cancel',
    'texture.list_commands', 'texture.describe_command', 'texture.document.open', 'texture.document.look', 'texture.document.edit', 'texture.document.revert', 'texture.document.save']);
  for (const [tool, contract] of Object.entries(textureToolContracts)) {
    assert.equal(contract.risk, tool === 'texture.inspect' ? 'read' : 'write');
    if ('command' in contract) assert.ok(ids.has(contract.command), contract.command);
    assert.equal(z.toJSONSchema(contract.input, { io: 'input' }).type, 'object');
  }
});

test('the typed tools accept Library IDs and supported generation and raster options', () => {
  const inspect = { assetId: target.assetId };
  const generate = { id: target.id, mesh: 'plane', resolution: 512, uvTiles: false, name: 'Stone' };
  const raster = { ...target, format: 'png', size: 1024, ts: 0 };
  assert.deepEqual(inspectInput.parse(inspect), inspect);
  assert.deepEqual(generateInput.parse(generate), generate);
  assert.deepEqual(exportInput.parse(raster), raster);
  assert.equal(inspectInput.safeParse({ assetId: '/etc/passwd' }).success, false);
  assert.equal(generateInput.safeParse({ ...generate, name: '/etc/passwd' }).success, false);
  assert.equal(generateInput.safeParse({ ...generate, name: 'Stone\u200B' }).success, false);
  assert.equal(generateInput.safeParse({ ...generate, resolution: 300 }).success, false);
  assert.equal(exportInput.safeParse({ ...raster, format: 'obj' }).success, false);
  assert.equal(exportInput.safeParse({ ...raster, dir: 'out' }).success, false);
});

test('command steps check path-like values recursively and allow literal text', () => {
  const literal = stepInput('resource.text', { text: '/etc/passwd\n../file https://example.com' });
  assert.deepEqual(anyCommandInput.parse(literal), literal);
  assert.ok(anyCommandInput.safeParse(stepInput('resource.import', { path: 'staged/tile.png' })).success);
  for (const params of [{ name: '/etc/passwd' }, { image: ['C:\\Windows\\system.ini'] }, { options: { path: 'staged/../tile.png' } },
    { options: { name: 'file:///etc/passwd' } }]) {
    assert.equal(anyCommandInput.safeParse(stepInput('resource.text', params)).success, false);
  }
});

test('command steps refuse invisible characters in IDs, keys and literal text', () => {
  for (const input of [
    stepInput('resource.\u202Etext', { text: 'Stone' }),
    stepInput('resource.text', { 'te\u200Bxt': 'Stone' }),
    stepInput('resource.text', { text: 'Stone\uFE0F' }),
    stepInput('resource.text', { text: 'Stone\uD800' }),
  ]) {
    assert.equal(anyCommandInput.safeParse(input).success, false);
  }
});

test('command steps cap count, UTF-8 bytes, nesting and numeric sizes', () => {
  const step = { command: 'resource.text', params: { text: 'é'.repeat(55_000) } };
  assert.ok(anyCommandInput.safeParse({ ...target, steps: [step, step] }).success);
  for (const steps of [
    [],
    [{ ...step, params: { text: 'é'.repeat(62_000) } }], Array(5).fill(step),
  ]) {
    assert.equal(anyCommandInput.safeParse({ ...target, steps }).success, false);
  }
  const nested = Array.from({ length: 80 }).reduce((value: unknown) => ({ value }), 'Stone');
  assert.equal(anyCommandInput.safeParse(stepInput('resource.text', { nested })).success, false);
  assert.equal(anyCommandInput.safeParse(stepInput('resource.text', { size: [400, 200_000] })).success, false);
});

test('undo and redo steps are refused toward texture.document.revert', () => {
  for (const command of ['edit.undo', 'edit.redo']) {
    const refused = anyCommandInput.safeParse(stepInput(command, {}));
    assert.match(refused.error?.message ?? '', /texture\.document\.revert/, command);
  }
});
