import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineArtifact, exampleId, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import { figcraftEngineArtifact, figcraftManifest, figcraftToolContracts } from '../index.js';
import { anyCommandInput, convertInput, exportInput, inspectInput } from '../contracts.js';
import catalog from '@sanaa/figcraft/testing' with { type: 'json' };

const target = { id: '00000000-0000-4000-8000-000000000002', assetId: exampleId };
const createLayer = 'node.create';
const step = (params: Record<string, unknown>) => ({ command: createLayer, params });
const request = (params: Record<string, unknown>) => ({ ...target, steps: [step(params)] });

test('the pinned catalog is sorted, unique and describes every command used by the typed tools', () => {
  engineArtifact.parse(figcraftEngineArtifact);
  assert.equal(catalog.engine, 'figcraft-cli');
  assert.equal(catalog.version, figcraftEngineArtifact.version);
  assert.equal(catalog.commands.length, 809);
  const ids = catalog.commands.map(entry => entry.id);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  assert.ok(ids.includes(createLayer));
  for (const contract of Object.values(figcraftToolContracts)) {
    if ('commands' in contract) {
      for (const command of contract.commands) assert.ok(ids.includes(command), command);
    }
  }
});

test('the manifest and schemas expose the FigCraft tools with their declared risks', () => {
  moduleManifest.parse(figcraftManifest);
  assert.deepEqual(figcraftManifest.tools, [...Object.keys(figcraftToolContracts), 'fig.job.get', 'fig.job.cancel', 'fig.list_commands', 'fig.describe_command',
    'fig.document.open', 'fig.document.look', 'fig.document.edit', 'fig.document.revert', 'fig.document.save']);
  assert.deepEqual(Object.values(figcraftToolContracts).map(contract => contract.risk), ['read', 'write', 'write', 'write']);
  for (const { input } of Object.values(figcraftToolContracts)) {
    assert.equal(z.toJSONSchema(input, { io: 'input' }).type, 'object');
  }
});

test('typed inspection, export and conversion accept Library IDs and engine options', () => {
  inspectInput.parse({ assetId: exampleId, scope: 'document', ids: [12, '0:14'], depth: 0, maxNodes: 100 });
  exportInput.parse({ ...target, format: 'jpg', ids: [12], scale: 2, quality: 90 });
  convertInput.parse({ ...target, format: 'penpot', strict: true });
  convertInput.parse({ ...target, format: 'json' });
});

test('typed inspection, export and conversion refuse invalid fields and host paths', () => {
  assert.equal(inspectInput.safeParse({ assetId: '/etc/passwd' }).success, false);
  assert.equal(inspectInput.safeParse({ assetId: exampleId, depth: -1 }).success, false);
  assert.equal(inspectInput.safeParse({ assetId: exampleId, ids: ['12\u200f'] }).success, false);
  assert.equal(exportInput.safeParse({ ...target, format: 'png', path: 'out.png' }).success, false);
  assert.equal(exportInput.safeParse({ ...target, format: 'png', scale: 65 }).success, false);
  assert.equal(exportInput.safeParse({ ...target, format: 'jpg', quality: 101 }).success, false);
  assert.equal(convertInput.safeParse({ ...target, format: 'sketch' }).success, false);
  assert.equal(convertInput.safeParse({ ...target, format: 'figcraft', inPlace: true }).success, false);
  assert.equal(convertInput.safeParse({ ...target, format: 'json', strict: true }).success, false);
});

test('catalog steps allow paths as literal layer text and refuse them in other strings', () => {
  anyCommandInput.parse(request({ type: 'text', text: '/etc/passwd', name: 'Heading' }));
  anyCommandInput.parse(request({ type: 'text', characters: 'See https://example.org\nRead ../guide.md' }));
  assertRefused(request({ name: '/etc/passwd' }), ['steps', 0, 'params', 'name'], /absolute path/);
  assertRefused(request({ children: [{ name: '../source' }] }), ['steps', 0, 'params', 'children', 0, 'name'], /path segment/);
  assertRefused(request({ label: 'https://example.org' }), ['steps', 0, 'params', 'label'], /link/);
});

test('catalog steps refuse hidden characters in commands, keys and literal text', () => {
  assertRefused({ ...target, steps: [{ command: createLayer + '\u200b', params: {} }] }, ['steps', 0, 'command'], /hidden/);
  assertRefused(request({ 'na\u034fme': 'Heading' }), ['steps', 0, 'params', 'na\u034fme'], /hidden/);
  assertRefused(request({ text: 'heading\u202e' }), ['steps', 0, 'params', 'text'], /hidden/);
  assertRefused(request({ characters: 'heading\ud800' }), ['steps', 0, 'params', 'characters'], /hidden/);
});

test('catalog steps enforce count, byte, nesting and numeric limits', () => {
  assertRefused({ ...target, steps: [] }, ['steps'], />=1/);
  assertRefused({ ...target, steps: Array.from({ length: 9 }, () => step({})) }, ['steps'], /<=8/);
  assertRefused(request({ text: 'é'.repeat(61_441) }), ['steps', 0, 'params'], /120 KB/);
  const steps = Array.from({ length: 5 }, () => step({ text: 'x'.repeat(110_000) }));
  assertRefused({ ...target, steps }, ['steps'], /512 KB/);
  const keys = Array<string>(8).fill('children');
  const nested = keys.reduce<Record<string, unknown>>(object => ({ children: object }), {});
  assertRefused(request(nested), ['steps', 0, 'params', ...keys], /8 levels/);
  assertRefused(request({ maxWidth: 16_385 }), ['steps', 0, 'params', 'maxWidth'], /16384/);
});

function assertRefused(input: unknown, path: (string | number)[], message: RegExp) {
  const result = anyCommandInput.safeParse(input);
  assert.equal(result.success, false);
  const [issue] = result.error.issues;
  assert.deepEqual(issue?.path, path);
  assert.match(issue?.message ?? '', message);
}
