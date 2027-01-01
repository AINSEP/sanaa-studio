import assert from 'node:assert/strict';
import test from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import { anyCommandInput, exportInput, generateInput, inspectInput, materialCommands, materialToolContracts, packageExtension } from '../contracts.js';
import { materialcraftEngineArtifact } from '../engine-artifact.js';
import { materialcraftManifest } from '../manifest.js';
import { materialCatalog, materialSource } from '../src/tools.js';
import { materialcraftCatalog } from '../testing/index.js';

const { example: { steps: [comment], ...target } } = materialToolContracts.runCommand;
assert.ok(comment);

test('a renamed package is still a MaterialCraft source and keeps its format', () => {
  const asset = { assetId: target.assetId, path: '/library/blob', mime: 'application/x-craft-project', kind: 'project', probe: {} } as const;
  const imported = (originalExtension: string) => ({ sourceIds: [], operation: 'asset.import', params: { engine: 'materialcraft', originalExtension } });
  const cases = [
    [{ name: 'Wood.SBS' }, 'sbs'], [{ name: 'Wood.mcraft' }, 'mcraft'], [{ name: 'Wood', provenance: imported('.sbs') }, 'sbs'],
    [{ name: 'Wood', provenance: imported('.mcraft') }, 'mcraft'], [{ name: 'Wood', importReceipt: { uploadId: target.id, name: 'Wood.sbs', folderId: null } }, 'sbs'],
  ] as const;
  for (const [known, extension] of cases) {
    materialSource({ ...asset, ...known });
    assert.equal(packageExtension(known), extension, known.name);
  }
  assert.throws(() => materialSource({ ...asset, name: 'Wood.mcraft', provenance: { ...imported('.tcraft'), params: { engine: 'texturecraft' } } }), /MaterialCraft package/);
  assert.throws(() => materialSource({ ...asset, name: 'Wood.tcraft' }), /MaterialCraft package/);
});

test('the verified engine and the catalog describe the same release', () => {
  assert.equal(materialcraftCatalog.engine, 'materialcraft-cli');
  assert.equal(materialcraftCatalog.version, engineArtifact.parse(materialcraftEngineArtifact).version);
  const ids = materialcraftCatalog.commands.map(row => row.id);
  assert.equal(ids.length, 137);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  for (const id of [...Object.values(materialCommands), comment.command]) assert.ok(ids.includes(id), id);
});

test('the manifest and tool contracts agree, and every example validates', () => {
  const specs = Object.values(materialToolContracts);
  const registered = moduleManifest.parse(materialcraftManifest).tools;
  for (const spec of specs) assert.ok(registered.includes(spec.id), spec.id);
  assert.deepEqual(specs.map(spec => spec.risk), ['read', 'write', 'write', 'write']);
  for (const { input, example } of specs) {
    assert.deepEqual(input.parse(example), example);
    assert.equal(z.toJSONSchema(input, { io: 'input' }).type, 'object');
  }
});

test('typed tools take asset IDs and catalog options while Sanaa supplies file paths', () => {
  assert.deepEqual(inspectInput.parse({ assetId: target.assetId, graph: 'folder/wood' }).graph, 'folder/wood');
  assert.ok(generateInput.safeParse({ id: target.id, template: 'atomics', name: 'Walnut', size: 1024, height: 512 }).success);
  assert.ok(exportInput.safeParse({ ...target, format: 'exr', depth: 32, size: [512, 256], outputs: ['baseColor'] }).success);

  assert.equal(inspectInput.safeParse({ assetId: target.assetId, graph: -1 }).success, false);
  assert.equal(inspectInput.safeParse({ assetId: '/etc/passwd' }).success, false);
  assert.equal(generateInput.safeParse({ id: target.id, template: 'atomics', name: '/etc/passwd' }).success, false);
  assert.equal(generateInput.safeParse({ id: target.id, template: 'atomics', size: 100 }).success, false);
  assert.equal(generateInput.safeParse({ id: target.id, template: 'unknown' }).success, false);
  assert.equal(exportInput.safeParse({ ...target, depth: 24 }).success, false);
  assert.equal(exportInput.safeParse({ ...target, size: [512, 8193] }).success, false);
  assert.equal(exportInput.safeParse({ ...target, dir: '/etc' }).success, false);
});

const commandRequest = (params: unknown) => ({ ...target, steps: [{ command: comment.command, params }] });

test('steps refuse paths in names and nested values while allowing literal comment text', () => {
  assert.ok(anyCommandInput.safeParse(commandRequest({ text: '/etc/passwd' })).success);
  const result = anyCommandInput.safeParse(commandRequest({ nested: [{ name: '/etc/passwd' }] }));
  assert.deepEqual(result.error?.issues[0]?.path, ['steps', 0, 'params', 'nested', 0, 'name']);
  for (const name of ['/etc/passwd', 'parent/../file', 'file:/etc/passwd', 'https://example.com']) {
    assert.equal(anyCommandInput.safeParse(commandRequest({ name })).success, false);
  }
});

test('steps refuse invisible characters in IDs, keys and values, including comment text', () => {
  assert.equal(anyCommandInput.safeParse({ ...target, steps: [{ ...comment, command: comment.command + '\u202e' }] }).success, false);
  assert.equal(anyCommandInput.safeParse(commandRequest({ 'te\u034fxt': 'plain text' })).success, false);
  assert.equal(anyCommandInput.safeParse(commandRequest({ text: 'hidden\u202etext' })).success, false);
  assert.ok(anyCommandInput.safeParse(commandRequest({ text: 'Visible text\nwith a line break' })).success);
});

test('steps bound count, UTF-8 bytes, nesting and numeric sizes', () => {
  assert.ok(anyCommandInput.safeParse({ ...target, steps: Array.from({ length: 8 }, () => comment) }).success);
  assert.equal(anyCommandInput.safeParse({ ...target, steps: Array.from({ length: 20 }, () => comment) }).success, true);
  assert.equal(anyCommandInput.safeParse(commandRequest({ text: 'é'.repeat(61_441) })).success, false);

  const medium = { ...comment, params: { text: 'a'.repeat(110_000) } };
  assert.ok(anyCommandInput.safeParse({ ...target, steps: [medium, medium] }).success);
  assert.equal(anyCommandInput.safeParse({ ...target, steps: Array(5).fill(medium) }).success, false);

  const deep = Array.from({ length: 80 }).reduce((value: unknown) => [value], 'text');
  assert.equal(anyCommandInput.safeParse(commandRequest({ text: deep })).success, false);
  const excessive = Array.from({ length: 10_000 }).reduce((value: unknown) => [value], 'text');
  assert.equal(anyCommandInput.safeParse(commandRequest({ text: excessive })).success, false);
  assert.equal(anyCommandInput.safeParse(commandRequest({ value: Infinity })).success, false);
  assert.equal(anyCommandInput.safeParse(commandRequest({ renderSize: [163_841, 128] })).success, false);
});

test('undo and redo steps are refused toward material.document.revert, and listed as unable to run', () => {
  for (const command of ['edit.undo', 'edit.redo']) {
    const refused = anyCommandInput.safeParse({ ...target, steps: [{ command, params: {} }] });
    assert.match(refused.error?.message ?? '', /material\.document\.revert/, command);
    assert.match(materialCatalog.byId.get(command)?.unavailable ?? '', /material\.document\.revert/, command);
  }
});
