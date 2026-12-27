import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import { effectcraftCatalog, effectcraftEngineArtifact, effectcraftManifest } from '../index.js';
import { applyInput, effectToolContracts, exportInput, listInput, runCommandInput } from '../contracts.js';
import { exampleVideoTarget } from '../testing/index.js';

const catalogIds = effectcraftCatalog.commands.map(row => row.id);
const commandIds = new Set(catalogIds);
const textStep = (params: Record<string, unknown>) => ({ command: 'layer.newText', params });
const request = (...steps: z.input<typeof runCommandInput>['steps']) => ({ ...exampleVideoTarget, steps });

test('the pinned catalog has sorted, unique commands in the PhotoCraft row format', () => {
  assert.equal(effectcraftCatalog.engine, 'effectcraft-cli');
  assert.equal(effectcraftCatalog.version, effectcraftEngineArtifact.version);
  assert.equal(catalogIds.length, 770);
  assert.deepEqual(catalogIds, [...commandIds].sort());
  for (const row of effectcraftCatalog.commands) {
    assert.deepEqual(Object.keys(row), ['id', 'label', 'params']);
    assert.ok(row.id && row.label && row.params);
  }
});

test('the manifest and artifact validate, and the typed tool commands are in the catalog', () => {
  assert.equal(moduleManifest.parse(effectcraftManifest).toolNamespace, 'effect');
  assert.deepEqual(Object.keys(engineArtifact.parse(effectcraftEngineArtifact).artifacts), ['darwin-arm64', 'darwin-x64', 'linux-x64']);
  assert.ok(Object.keys(effectToolContracts).every(id => effectcraftManifest.tools.includes(id)));
  assert.deepEqual(Object.values(effectToolContracts).map(tool => tool.risk), ['read', 'write', 'write', 'write']);
  for (const tool of Object.values(effectToolContracts)) {
    assert.equal(z.toJSONSchema(tool.input, { io: 'input' }).type, 'object');
    if ('commands' in tool) for (const id of tool.commands) assert.ok(commandIds.has(id), id);
  }
  assert.ok(commandIds.has(textStep({}).command));
});

test('typed inputs accept native selectors and render options', () => {
  assert.deepEqual(listInput.parse({}), {});
  assert.deepEqual(listInput.parse({ filter: 'Gaussian Blur' }), { filter: 'Gaussian Blur' });
  const apply = { ...exampleVideoTarget, effect: 'ec.blur.gaussian', layers: [3, '#1', 'Video'] };
  const render = { ...exampleVideoTarget, comp: 'Main', format: 'webm', resolution: 'half', audio: 'off' };
  assert.deepEqual(applyInput.parse(apply), apply);
  assert.deepEqual(exportInput.parse(render), render);
  assert.equal(exportInput.parse(exampleVideoTarget).format, 'h264');
});

test('effect.apply takes settings for the effect, checked like other text', () => {
  const apply = { ...exampleVideoTarget, effect: 'Gaussian Blur', settings: { blurriness: 20, repeatEdge: true, color: [1, 0, 0, 1] } };
  assert.deepEqual(applyInput.parse(apply), apply);
  assert.equal(applyInput.safeParse({ ...apply, settings: { blurriness: { nested: 1 } } }).success, false);
  assert.equal(applyInput.safeParse({ ...apply, settings: { name: '/etc/passwd' } }).success, false);
});

test('typed inputs reject hidden text, caller paths, invalid selectors and unsupported formats', () => {
  assert.equal(listInput.safeParse({ filter: 'blur\u200B' }).success, false);
  assert.equal(applyInput.safeParse({ ...exampleVideoTarget, effect: '/etc/passwd' }).success, false);
  assert.equal(applyInput.safeParse({ ...exampleVideoTarget, effect: 'Glow', layers: [0] }).success, false);
  assert.equal(exportInput.safeParse({ ...exampleVideoTarget, comp: '../clip' }).success, false);
  assert.equal(exportInput.safeParse({ ...exampleVideoTarget, output: 'clip.mp4' }).success, false);
  assert.equal(exportInput.safeParse({ ...exampleVideoTarget, format: 'png' }).success, false);
  assert.equal(runCommandInput.safeParse({ ...request(textStep({})), assetId: 'clip.mp4' }).success, false);
});

test('catalog steps distinguish literal text from names and other parameters', () => {
  const good = request(textStep({ name: 'Title', text: '/etc/passwd\nVisit https://example.com' }));
  assert.deepEqual(runCommandInput.parse(good), good);
  const bad = runCommandInput.safeParse(request(textStep({ name: '/etc/passwd' })));
  assert.equal(bad.success, false);
  if (!bad.success) assert.deepEqual(bad.error.issues[0]?.path, ['steps', 0, 'params', 'name']);
  for (const value of ['../clip', 'C:\\Users\\clip', 'file:///clip']) {
    assert.equal(runCommandInput.safeParse(request(textStep({ options: [{ name: value }] }))).success, false);
  }
});

test('catalog steps reject hidden characters in command IDs, keys and literal text', () => {
  for (const hidden of ['\u200B', '\u202E', '\uFE0F', '\uD800']) {
    assert.equal(runCommandInput.safeParse(request({ ...textStep({}), command: 'layer.new' + hidden })).success, false);
    assert.equal(runCommandInput.safeParse(request(textStep({ ['na' + hidden + 'me']: 'Title' }))).success, false);
    assert.equal(runCommandInput.safeParse(request(textStep({ text: 'Title' + hidden }))).success, false);
  }
});

test('catalog steps have count, byte, depth and numeric limits', () => {
  const large = textStep({ text: 'é'.repeat(61_441) });
  const medium = textStep({ text: 'x'.repeat(110_000) });
  assert.equal(runCommandInput.safeParse(request(medium, medium)).success, true);
  assert.equal(runCommandInput.safeParse(request()).success, false);
  assert.equal(runCommandInput.safeParse(request(...Array.from({ length: 20 }, () => textStep({})))).success, true);
  assert.equal(runCommandInput.safeParse(request(large)).success, false);
  assert.equal(runCommandInput.safeParse(request(medium, medium, medium, medium, medium)).success, false);
  const deep = Array.from({ length: 80 }).reduce<unknown>(nested => ({ nested }), {});
  assert.equal(runCommandInput.safeParse(request(textStep({ deep }))).success, false);
  assert.equal(runCommandInput.safeParse(request(textStep({ size: [200_000, 1] }))).success, false);
});
