import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import { addSlideInput, anyCommandInput, deckTools, exportInput, inspectInput } from '../contracts.js';
import { deckcraftEngineArtifact, deckcraftManifest } from '../index.js';
import { deckSource, deckTarget } from '../testing/index.js';

const catalog = z.object({
  engine: z.literal('deckcraft-cli'),
  version: z.string(),
  commands: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), params: z.string() })).min(1),
}).parse(JSON.parse(readFileSync(new URL('../catalog/0.20.0.json', import.meta.url), 'utf8')));

test('the pinned catalog is sorted and has unique command IDs', () => {
  const ids = catalog.commands.map(command => command.id);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  assert.equal(catalog.version, deckcraftEngineArtifact.version);
});

test('the manifest and tool contracts agree, and each fixed command is in the catalog', () => {
  assert.ok(Object.keys(deckTools).every(id => moduleManifest.parse(deckcraftManifest).tools.includes(id)));
  const catalogIds = new Set(catalog.commands.map(command => command.id));
  for (const tool of Object.values(deckTools)) {
    if ('command' in tool) assert.ok(catalogIds.has(tool.command), tool.command);
    assert.equal(z.toJSONSchema(tool.input).type, 'object');
  }
  assert.deepEqual(Object.values(deckTools).map(tool => tool.risk), ['read', 'write', 'write', 'write', 'write']);
});

test('the engine artifact offers the pinned CLI on both Mac architectures', () => {
  const artifact = engineArtifact.parse(deckcraftEngineArtifact);
  assert.deepEqual(Object.keys(artifact.artifacts).sort(), ['darwin-arm64', 'darwin-x64', 'linux-x64']);
  assert.deepEqual(artifact.artifacts['darwin-arm64'], artifact.artifacts['darwin-x64']);
  assert.equal(artifact.artifacts['darwin-arm64']?.executable, catalog.engine);
});

test('inspect accepts a Library ID and refuses file paths', () => {
  assert.deepEqual(inspectInput.parse(deckSource), deckSource);
  assert.equal(inspectInput.safeParse({ assetId: '/tmp/source.deckcraft' }).success, false);
  assert.equal(inspectInput.safeParse({ ...deckSource, path: 'source.deckcraft' }).success, false);
});

test('export accepts the PDF options and leaves the output path to the host', () => {
  assert.equal(exportInput.parse(deckTarget).format, 'pdf');
  const handouts = { ...deckTarget, format: 'pdf', layout: 'handouts', perPage: 6, slides: '1-3,5', dpi: 200 };
  assert.deepEqual(exportInput.parse(handouts), handouts);
  assert.deepEqual(exportInput.parse({ ...deckTarget, slides: [2, 0] }).slides, [2, 0]);
  for (const params of [{ format: 'pptx' }, { dpi: 601 }, { perPage: 5 }, { slides: [-1] }, { slides: '0-3' }, { path: 'out.pdf' }]) {
    assert.equal(exportInput.safeParse({ ...deckTarget, ...params }).success, false);
  }
});

test('add slide accepts custom layout names, an insertion index and multiline slide text', () => {
  const slide = { ...deckTarget, layout: 'Quarterly results', at: 0, title: 'Files', body: '/etc/passwd\n\tIndented item' };
  assert.deepEqual(addSlideInput.parse(slide), slide);
  for (const params of [{ at: -1 }, { layout: '/etc/passwd' }, { title: 'Hidden \u202Etext' }, { body: 'Hidden \u034Ftext' }]) {
    assert.equal(addSlideInput.safeParse({ ...deckTarget, ...params }).success, false);
  }
});

test('catalog steps allow literal paths in slide text and refuse path-like values in other fields', () => {
  assert.equal(steps([{ command: 'text.set', params: { text: '/etc/passwd' } }]).success, true);
  assert.equal(steps([{ command: 'insert.picture', params: { path: 'source.png' } }]).success, true);
  for (const name of ['/etc/passwd', 'C:\\Windows', '~/deck', 'assets/../deck', 'file:/tmp/deck', 'https://example.com']) {
    const result = steps([{ command: 'insert.picture', params: { details: [{ name }] } }]);
    assert.equal(result.success, false, name);
    assert.deepEqual(result.error?.issues[0]?.path, ['steps', 0, 'params', 'details', 0, 'name']);
  }
});

test('catalog steps refuse invisible names and values even in free text', () => {
  for (const step of [
    { command: 'text.\u200Bset', params: {} },
    { command: 'text.set', params: { 'te\u034Fxt': 'visible' } },
    { command: 'text.set', params: { text: 'hidden\uFE0F' } },
  ]) assert.equal(steps([step]).success, false);
});

test('catalog steps limit count, nesting, sizes and UTF-8 JSON bytes', () => {
  const step = { command: 'text.set', params: { text: 'é'.repeat(55_000) } };
  assert.equal(steps([step, step]).success, true);
  assert.equal(steps(Array(5).fill(step)).success, false);
  assert.equal(steps([{ command: step.command, params: { text: 'é'.repeat(61_441) } }]).success, false);
  assert.equal(steps([]).success, false);
  assert.equal(steps(Array.from({ length: 20 }, () => ({ command: step.command, params: {} }))).success, true);
  assert.equal(steps([{ command: step.command, params: { width: 163841 } }]).success, false);
  const nested = Array.from({ length: 80 }).reduce<Record<string, unknown>>(params => ({ nested: params }), {});
  assert.equal(steps([{ command: step.command, params: nested }]).success, false);
});

function steps(value: unknown[]) {
  return anyCommandInput.safeParse({ ...deckTarget, steps: value });
}
