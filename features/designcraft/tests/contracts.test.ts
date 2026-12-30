import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import catalog from '../catalog/0.23.0.json' with { type: 'json' };
import { convertInput, createInput, exportInput, inspectInput, runCommandInput } from '../contracts.js';
import { designcraftEngineArtifact, designcraftManifest, designToolContracts } from '../index.js';
import { designcraftTarget, designcraftTextFrame } from '../testing/index.js';

test('the verified release catalog has one sorted row per command', () => {
  assert.equal(catalog.engine, 'designcraft-cli');
  assert.equal(catalog.version, designcraftEngineArtifact.version);
  assert.equal(catalog.commands.length, 612);
  const ids = catalog.commands.map(({ id }) => id);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  for (const row of catalog.commands) {
    assert.deepEqual(Object.keys(row), ['id', 'label', 'params']);
    assert.ok(row.id && row.label && row.params);
  }
  assert.ok(engineArtifact.safeParse(designcraftEngineArtifact).success);
});

test('the manifest names every tool and all fixed engine commands are in the catalog', () => {
  const manifest = moduleManifest.parse(designcraftManifest);
  assert.deepEqual(manifest.tools, [...Object.keys(designToolContracts), 'design.job.get', 'design.job.cancel', 'design.list_commands', 'design.describe_command', 'design.document.open', 'design.document.look', 'design.document.edit', 'design.document.revert', 'design.document.save']);
  assert.deepEqual(Object.values(designToolContracts).map(tool => tool.risk), ['read', 'write', 'write', 'write', 'write']);
  const ids = new Set(catalog.commands.map(row => row.id));
  for (const [tool, { commands, input }] of Object.entries(designToolContracts)) {
    for (const command of Object.values(commands)) assert.ok(ids.has(command), tool + ' references ' + command);
    assert.ok(z.toJSONSchema(input, { io: 'input' }));
  }
  assert.ok(ids.has(designcraftTextFrame.command));
});

test('inspect takes a Library asset ID and refuses a file path', () => {
  const { assetId } = designcraftTarget;
  assert.deepEqual(inspectInput.parse({ assetId }), { assetId });
  assert.equal(inspectInput.safeParse({ assetId: '/etc/passwd' }).success, false);
  assert.equal(inspectInput.safeParse({ assetId, path: '/etc/passwd' }).success, false);
});

test('PDF export takes 1-based page lists or ranges and known PDF standards', () => {
  const pdf = { ...designcraftTarget, format: 'pdf', standard: 'x4', bleed: true };
  assert.ok(exportInput.safeParse({ ...pdf, pages: '1-3,5' }).success);
  assert.ok(exportInput.safeParse({ ...pdf, pages: [1, 3] }).success);
  assert.ok(exportInput.safeParse(pdf).success);
  for (const invalid of [{ pages: [0] }, { pages: '0-2' }, { pages: '/etc/passwd' }, { standard: 'x2' }, { path: 'out.pdf' }]) {
    assert.equal(exportInput.safeParse({ ...pdf, ...invalid }).success, false);
  }
});

test('conversion takes a target format without requiring an IDML loss opt-in', () => {
  assert.ok(convertInput.safeParse({ ...designcraftTarget, format: 'designcraft' }).success);
  const idml = { ...designcraftTarget, format: 'idml' };
  assert.deepEqual(convertInput.parse(idml), idml);
  assert.ok(convertInput.safeParse({ ...idml, allowLoss: true }).success);
  assert.equal(convertInput.safeParse({ ...idml, format: 'designcraft', allowLoss: true }).success, false);
  assert.equal(convertInput.safeParse({ ...idml, format: 'png' }).success, false);
});

function runWith(params: Record<string, unknown>) {
  return runCommandInput.safeParse({ ...designcraftTarget, steps: [{ ...designcraftTextFrame, params }] });
}

test('catalog steps keep story text and refuse paths and links in other fields', () => {
  assert.ok(runCommandInput.safeParse({ ...designcraftTarget, steps: [designcraftTextFrame] }).success);
  assert.ok(runWith({ text: '/etc/passwd\nvisit https://example.com\t' }).success);
  assert.ok(runWith({ name: 'Chapter 1' }).success);
  for (const name of ['/etc/passwd', 'C:\\Windows', '../outside', 'file:///tmp/a', 'https://example.com']) {
    const result = runWith({ nested: [{ name }] });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0]?.path, ['steps', 0, 'params', 'nested', 0, 'name']);
  }
});

test('catalog steps refuse hidden characters in command IDs, keys and values', () => {
  const hidden = '\u200B';
  const step = { ...designcraftTextFrame, command: designcraftTextFrame.command + hidden };
  assert.equal(runCommandInput.safeParse({ ...designcraftTarget, steps: [step] }).success, false);
  assert.equal(runWith({ ['na' + hidden + 'me']: 'Chapter 1' }).success, false);
  assert.equal(runWith({ text: 'Chapter' + hidden + '1' }).success, false);
  assert.equal(runWith({ text: 'Chapter\uFE0F1' }).success, false);
});

test('catalog steps bound count, UTF-8 bytes, nesting and numeric sizes', () => {
  const request = { ...designcraftTarget, steps: Array(20).fill(designcraftTextFrame) };
  assert.equal(runCommandInput.safeParse(request).success, true);
  assert.equal(runCommandInput.safeParse({ ...request, steps: [] }).success, false);
  assert.equal(runWith({ text: 'é'.repeat(61_441) }).success, false);
  const step = { ...designcraftTextFrame, params: { text: 'a'.repeat(110_000) } };
  assert.ok(runWith(step.params).success);
  assert.equal(runCommandInput.safeParse({ ...request, steps: Array(5).fill(step) }).success, false);
  const nested = Array.from({ length: 80 }).reduce<unknown>(child => ({ child }), {});
  assert.equal(runWith({ nested }).success, false);
  assert.equal(runWith({ frameWidth: 163_841 }).success, false);
});

test('a new layout takes only an id, with optional name, file.new settings and first steps', () => {
  const { id } = designcraftTarget;
  assert.deepEqual(createInput.parse({ id }), { id });
  const full = { id, name: 'Flyer', preset: 'A4', pages: 2, margins: 36, facingPages: false, steps: [designcraftTextFrame] };
  assert.deepEqual(createInput.parse(full), full);
  for (const extra of [
    { assetId: designcraftTarget.assetId }, { path: 'out/flyer.designcraft' }, { name: '../flyer' }, { preset: '/etc/passwd' },
    { width: 0 }, { height: 20_000 }, { pages: 0 }, { columns: 41 }, { bleed: -1 },
    { steps: [{ command: 'file.place', params: { path: '/etc/passwd' } }] },
  ]) assert.equal(createInput.safeParse({ id, ...extra }).success, false, JSON.stringify(extra));
});

test('history steps are refused toward design.document.revert', () => {
  for (const command of ['edit.undo', 'edit.redo', 'edit.history.go', 'edit.history.delete', 'file.revert']) {
    const refused = runCommandInput.safeParse({ ...designcraftTarget, steps: [{ command, params: {} }] });
    assert.match(refused.error?.message ?? '', /design\.document\.revert/, command);
  }
});
