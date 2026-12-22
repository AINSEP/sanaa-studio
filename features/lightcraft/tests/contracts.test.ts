import assert from 'node:assert/strict';
import test from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import catalog from '../catalog/0.23.0.json' with { type: 'json' };
import { anyCommandInput, applyInput, exportInput, inspectInput, lightcraftToolContracts, maxSteps } from '../contracts.js';
import { lightcraftEngineArtifact, lightcraftManifest } from '../index.js';
import { lightcraftExamples } from '../testing/index.js';

const { id, assetId, steps } = lightcraftExamples['light.run_command'];
const applyCommand = lightcraftToolContracts['light.apply'].command;
const exportCommand = lightcraftToolContracts['light.export'].command;
const parseSteps = (steps: unknown) => anyCommandInput.safeParse({ id, assetId, steps });

test('the pinned headless catalog has all 434 commands in ID order', () => {
  const ids = catalog.commands.map(row => row.id);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  assert.equal(ids.length, 434);
  assert.equal(catalog.engine, 'lightcraft-cli');
  assert.equal(catalog.version, lightcraftEngineArtifact.version);
  for (const row of catalog.commands) assert.deepEqual(Object.keys(row), ['id', 'label', 'params'], row.id);
});

test('the module declares its contracts, typed engine commands and macOS builds', () => {
  assert.equal(moduleManifest.parse(lightcraftManifest).toolNamespace, 'light');
  assert.deepEqual(lightcraftManifest.tools, [...Object.keys(lightcraftToolContracts), 'light.list_commands', 'light.describe_command', 'light.job.get', 'light.job.cancel',
    'light.document.open', 'light.document.look', 'light.document.edit', 'light.document.revert', 'light.document.save']);
  assert.deepEqual(lightcraftManifest.slots, []);
  assert.deepEqual(Object.keys(engineArtifact.parse(lightcraftEngineArtifact).artifacts).sort(), ['darwin-arm64', 'darwin-x64', 'linux-x64']);
  const ids = new Set(catalog.commands.map(row => row.id));
  for (const [tool, contract] of Object.entries(lightcraftToolContracts)) {
    assert.equal(contract.risk, tool === 'light.inspect' ? 'read' : 'write');
    if ('command' in contract) assert.ok(ids.has(contract.command), contract.command);
  }
});

test('all tools accept their examples and describe their input as JSON Schema', () => {
  for (const [tool, example] of Object.entries(lightcraftExamples)) {
    const contract = lightcraftToolContracts[tool as keyof typeof lightcraftToolContracts];
    assert.deepEqual(contract.input.parse(example), example);
    assert.equal(z.toJSONSchema(contract.input, { io: 'input' }).type, 'object');
  }
});

test('typed tools check Library IDs, develop controls and supported export options', () => {
  assert.equal(inspectInput.safeParse({ assetId: '/tmp/source.jpg' }).success, false);
  assert.equal(inspectInput.safeParse({ assetId, id: 1 }).success, false);
  for (const values of [{}, { 'light.exposure': 5.01 }, { 'color.saturation': '5' }, { unknown: 1 }]) {
    assert.equal(applyInput.safeParse({ id, assetId, values }).success, false);
  }
  const base = lightcraftExamples['light.export'];
  assert.equal(exportInput.safeParse({ ...base, longEdge: 0 }).success, true);
  for (const options of [{ quality: 101 }, { longEdge: 8193 }, { format: 'original' }, { path: 'result.png' }]) {
    assert.equal(exportInput.safeParse({ ...base, ...options }).success, false);
  }
});

test('catalog steps reject paths in parameters and allow literal text', () => {
  const command = 'album.create';
  assert.ok(catalog.commands.some(row => row.id === command));
  const refusal = parseSteps([{ command, params: { name: '/etc/passwd' } }]);
  assert.equal(refusal.success, false);
  assert.deepEqual(refusal.error?.issues[0]?.path, ['steps', 0, 'params', 'name']);
  const watermark = { text: '/etc/passwd' };
  assert.equal(parseSteps([{ command: exportCommand, params: { watermark } }]).success, true);
  for (const path of ['../source.jpg', 'https://example.com/source.jpg', 'C:\\source.jpg']) {
    assert.equal(parseSteps([{ command: exportCommand, params: { options: [{ path }] } }]).success, false);
  }
});

test('hidden characters are refused in IDs, keys and free text', () => {
  for (const step of [
    { command: applyCommand + '\u200B', params: {} },
    { command: exportCommand, params: { 'watermark\u034F': 'hello' } },
    { command: exportCommand, params: { watermark: { text: 'a\u202Eb' } } },
    { command: exportCommand, params: { watermark: { text: 'a\uD800b' } } },
  ]) assert.equal(parseSteps([step]).success, false);
  assert.equal(parseSteps([{ command: exportCommand, params: { watermark: { text: '日本語\n😀\tLightCraft' } } }]).success, true);
});

test('catalog steps are bounded by count, UTF-8 bytes, nesting and size parameters', () => {
  const copySteps = (count: number) => Array.from({ length: count }, () => steps[0]);
  assert.equal(parseSteps([]).success, false);
  assert.equal(parseSteps(copySteps(maxSteps)).success, true);
  assert.equal(parseSteps(copySteps(maxSteps + 1)).success, false);
  const textStep = (length: number) => ({ command: exportCommand, params: { watermark: { text: 'é'.repeat(length) } } });
  assert.equal(parseSteps([textStep(9_000)]).success, false);
  assert.equal(parseSteps([textStep(6_000), textStep(6_000)]).success, true);
  assert.equal(parseSteps([textStep(6_000), textStep(6_000), textStep(6_000)]).success, false);
  const deep = Array.from({ length: 9 }).reduce<unknown>(item => ({ item }), 0);
  assert.equal(parseSteps([{ command: applyCommand, params: { deep } }]).success, false);
  assert.equal(parseSteps([{ command: exportCommand, params: { longEdge: 16_385 } }]).success, false);
});
