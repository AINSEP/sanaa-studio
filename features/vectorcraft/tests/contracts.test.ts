import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import {
  convertInput, exportInput, inspectInput, runCommandInput,
  vectorToolContracts,
} from '../contracts.js';
import { vectorcraftEngineArtifact } from '../engine-artifact.js';
import { vectorcraftManifest } from '../manifest.js';
import { vectorJobTarget } from '../testing/index.js';

const source = readFileSync(new URL('../catalog/0.25.3.json', import.meta.url), 'utf8');
const catalog = z.strictObject({
  engine: z.literal('vectorcraft-cli'),
  version: z.literal('0.25.3'),
  commands: z.array(z.strictObject({ id: z.string().min(1), label: z.string(), params: z.string() })).min(1),
}).parse(JSON.parse(source));
const rectangle = { command: 'shape.rectangle', params: { x: 0, y: 0, width: 100, height: 60 } };

test('the pinned catalog has one row per line with sorted and unique command IDs', () => {
  const ids = catalog.commands.map(row => row.id);
  assert.equal(source.trimEnd().split('\n').length, ids.length + 2);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [...ids].sort());
  assert.equal(catalog.version, engineArtifact.parse(vectorcraftEngineArtifact).version);
});

test('every tool declares its risk and uses commands from the catalog', () => {
  const ids = new Set(catalog.commands.map(row => row.id));
  const registered = moduleManifest.parse(vectorcraftManifest).tools;
  for (const id of Object.keys(vectorToolContracts)) assert.ok(registered.includes(id), id);
  assert.deepEqual(Object.values(vectorToolContracts).map(tool => tool.risk), ['read', 'write', 'write', 'write']);
  for (const tool of Object.values(vectorToolContracts)) {
    for (const command of tool.commands) assert.ok(ids.has(command), command);
    assert.doesNotThrow(() => z.toJSONSchema(tool.input, { io: 'input' }));
  }
  assert.ok(ids.has(rectangle.command));
});

test('inspect and convert accept Library inputs and reject caller-supplied paths', () => {
  const { assetId } = vectorJobTarget;
  assert.equal(inspectInput.safeParse({ assetId, depth: 0, kind: 'Path', limit: 5 }).success, true);
  assert.equal(inspectInput.safeParse({ assetId, kind: '/etc/passwd' }).success, false);
  assert.equal(inspectInput.safeParse({ assetId, depth: -1 }).success, false);
  assert.equal(convertInput.safeParse({ ...vectorJobTarget, format: 'svg', artboard: 0 }).success, true);
  assert.equal(convertInput.safeParse({ ...vectorJobTarget, format: 'webp' }).success, false);
  assert.equal(convertInput.safeParse({ ...vectorJobTarget, format: 'svg', path: '/etc/passwd' }).success, false);
});

test('export accepts format-specific options with valid ranges', () => {
  assert.equal(exportInput.safeParse({ ...vectorJobTarget, format: 'svg', outlineText: true, decimals: 5 }).success, true);
  assert.equal(exportInput.safeParse({ ...vectorJobTarget, format: 'png', scale: 2, background: '#abcdef' }).success, true);
  assert.equal(exportInput.safeParse({ ...vectorJobTarget, format: 'pdf', artboard: 0 }).success, true);
  assert.equal(exportInput.safeParse({ ...vectorJobTarget, format: 'png', scale: 65 }).success, false);
  assert.equal(exportInput.safeParse({ ...vectorJobTarget, format: 'pdf', scale: 2 }).success, false);
  assert.equal(exportInput.safeParse({ ...vectorJobTarget, format: 'svg', decimals: 8 }).success, false);
});

test('catalog steps allow ordinary parameters and literal artwork text', () => {
  const steps = [rectangle, { command: 'text.create', params: { x: 0, y: 0, text: '/etc/passwd\nhttps://example.com' } }];
  assert.deepEqual(runCommandInput.parse({ ...vectorJobTarget, steps, format: 'svg' }).steps, steps);
});

test('catalog steps reject paths and URLs even inside nested parameters', () => {
  const steps = [{ ...rectangle, params: { style: { name: ['/etc/passwd'] } } }];
  const result = runCommandInput.safeParse({ ...vectorJobTarget, steps });
  assert.equal(result.success, false);
  assert.deepEqual(result.error?.issues[0]?.path, ['steps', 0, 'params', 'style', 'name', 0]);
  for (const path of ['../outside', 'C:\\Windows', '\\\\host\\file', '~/file', 'file:///etc/passwd', 'https://example.com']) {
    assert.equal(runCommandInput.safeParse({ ...vectorJobTarget, steps: [{ ...rectangle, params: { name: path } }] }).success, false);
  }
});

test('catalog steps reject invisible characters in IDs, keys and artwork text', () => {
  const hidden = [
    { ...rectangle, command: 'shape.\u200brectangle' },
    { ...rectangle, params: { 'na\u034fme': 'box' } },
    { command: 'text.create', params: { text: 'Hello\u202e world' } },
    { command: 'text.create', params: { text: 'Hello\u{e0100} world' } },
  ];
  for (const step of hidden) assert.equal(runCommandInput.safeParse({ ...vectorJobTarget, steps: [step] }).success, false);
});

test('catalog steps bound their count, UTF-8 size, nesting and large dimensions', () => {
  const textStep = (length: number) => ({ command: 'text.create', params: { text: 'é'.repeat(length) } });
  const nested = Array.from({ length: 8 }).reduce<unknown>(value => ({ value }), 'box');
  const invalid = [
    [],
    Array.from({ length: 9 }, () => rectangle),
    [textStep(8_200)],
    Array.from({ length: 3 }, () => textStep(6_000)),
    [{ ...rectangle, params: { nested } }],
    [{ ...rectangle, params: { ...rectangle.params, width: 16_385 } }],
    [{ ...rectangle, params: { ...rectangle.params, width: NaN } }],
  ];
  assert.equal(runCommandInput.safeParse({ ...vectorJobTarget, steps: [textStep(8_000)] }).success, true);
  for (const steps of invalid) assert.equal(runCommandInput.safeParse({ ...vectorJobTarget, steps }).success, false);
});
