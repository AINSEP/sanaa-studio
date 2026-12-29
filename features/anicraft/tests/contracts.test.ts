import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import { anicraftToolContracts, anyCommandInput, createInput, exportInput, inspectInput, videoImportCommands } from '../contracts.js';
import { anicraftEngineArtifact, anicraftManifest } from '../index.js';
import { animationAsset, animationWrite } from '../testing/index.js';

const catalog = z.object({
  engine: z.literal('anicraft-cli'),
  version: z.literal('0.3.0'),
  commands: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), params: z.string() })),
}).parse(JSON.parse(readFileSync(new URL('../catalog/0.3.0.json', import.meta.url), 'utf8')));

test('the verified headless catalog has all 406 commands, sorted and unique', () => {
  const ids = catalog.commands.map(command => command.id);
  assert.equal(ids.length, 406);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  assert.equal(catalog.version, engineArtifact.parse(anicraftEngineArtifact).version);
});

test('the manifest lists the four contracts and each fixed command is in the catalog', () => {
  const { tools } = moduleManifest.parse(anicraftManifest);
  assert.deepEqual(tools.slice(0, 4), Object.keys(anicraftToolContracts));
  assert.deepEqual(Object.values(anicraftToolContracts).map(tool => tool.risk), ['read', 'write', 'write', 'write']);
  const catalogIds = new Set(catalog.commands.map(command => command.id));
  const fixedIds = [anicraftToolContracts['anim.create'].command, anicraftToolContracts['anim.inspect'].command, ...Object.values(anicraftToolContracts['anim.export'].commands)];
  for (const id of fixedIds) assert.ok(catalogIds.has(id), id);
});

test('inspect and export take Library IDs and the parameters for each output format', () => {
  assert.deepEqual(inspectInput.parse(animationAsset), animationAsset);
  assert.equal(inspectInput.safeParse({ assetId: '/tmp/source.anicraft' }).success, false);
  assert.equal(inspectInput.safeParse({ ...animationAsset, frame: 0 }).success, false);
  for (const options of [
    { format: 'png', frame: 0, scale: 0.25, background: false },
    { format: 'gif', from: 0, to: 1, loop: false },
    { format: 'apng', from: 0, to: 1, loop: 2, background: false },
    { format: 'webp', loop: true },
    { format: 'webm', from: 0, to: 1, audio: false },
  ]) assert.deepEqual(exportInput.parse({ ...animationWrite, ...options }), { ...animationWrite, ...options });
});

test('export refuses caller paths, invalid frame ranges and options from a different format', () => {
  for (const options of [
    { format: 'png', path: '/tmp/frame.png' },
    { format: 'png', frame: -1 },
    { format: 'png', scale: 0 },
    { format: 'png', from: 0 },
    { format: 'gif', loop: 2 },
    { format: 'gif', from: 4, to: 2 },
    { format: 'apng', loop: 65_536 },
    { format: 'svg' },
    { format: 'webm', path: 'clip.webm' },
    { format: 'webm', ffmpeg: 'ffmpeg' },
  ]) assert.equal(exportInput.safeParse({ ...animationWrite, ...options }).success, false, JSON.stringify(options));
  const mp4 = exportInput.safeParse({ ...animationWrite, format: 'mp4' });
  assert.match(mp4.error?.issues[0]?.message ?? '', /requires x264.*Export WebM.*media\.ffmpeg\.status/);
});

function runStep(params: Record<string, unknown>, command = 'text.create', extra: object = {}) {
  return anyCommandInput.safeParse({ ...animationWrite, ...extra, steps: [{ command, params }] });
}

test('command steps accept all catalog IDs, staged relative paths and literal stage text', () => {
  // A video import takes a Library video beside its step, and video export goes through the typed export tool.
  for (const { id } of catalog.commands) {
    const video = videoImportCommands.includes(id) ? { videoAssetId: animationWrite.assetId } : {};
    assert.equal(runStep({}, id, video).success, id !== 'file.export_video', id);
  }
  assert.match(runStep({}, 'file.export_video').error?.issues[0]?.message ?? '', /uses anim.export/);
  assert.equal(runStep({ text: '/etc/passwd\nhttps://example.com\t../literal' }).success, true);
  assert.equal(runStep({ path: 'frame.png' }, 'file.export_png').success, true);
});

test('command steps reject paths in names, links, and hidden characters in text, keys and IDs', () => {
  for (const params of [
    { name: '/etc/passwd' },
    { path: 'in/../source.anicraft' },
    { path: 'https://example.com/source.anicraft' },
    { nested: [{ name: '~someone/source.anicraft' }] },
    { text: 'hidden\u202E' },
    { text: 'invisible\u034F' },
    { 'na\tme': 'Layer' },
  ]) assert.equal(runStep(params).success, false, JSON.stringify(params));
  assert.equal(runStep({}, 'text.\u200Bcreate').success, false);
  assert.equal(runStep({}, 'text.create\n').success, false);

  const result = runStep({ nested: [{ name: '/etc/passwd' }] });
  assert.equal(result.success, false);
  assert.deepEqual(result.error.issues.map(issue => issue.path), [['steps', 0, 'params', 'nested', 0, 'name']]);
});

test('command steps bound count, UTF-8 size, nesting and render dimensions', () => {
  const step = { command: 'text.create', params: { text: '界'.repeat(36_000) } };
  assert.equal(anyCommandInput.safeParse({ ...animationWrite, steps: [] }).success, false);
  assert.equal(anyCommandInput.safeParse({ ...animationWrite, steps: [step, step] }).success, true);
  assert.equal(anyCommandInput.safeParse({ ...animationWrite, steps: Array(5).fill(step) }).success, false);
  assert.equal(runStep({ text: '界'.repeat(41_000) }).success, false);
  assert.equal(runStep({ width: 163_841 }).success, false);
  assert.equal(runStep({ key: Array.from({ length: 80 }).reduce<unknown>(value => [value], true) }).success, false);
  const cycle: Record<string, unknown> = {};
  cycle.self = cycle;
  assert.equal(runStep({ cycle }).success, false);
  assert.equal(runStep({ value: 1n }).success, false);
});

test('a new document takes only an id, with optional name, stage settings and first steps', () => {
  const { id } = animationWrite;
  assert.deepEqual(createInput.parse({ id }), { id });
  const full = { id, name: 'Bouncing ball', width: 640, height: 360, fps: 12, steps: [{ command: 'layer.new', params: { name: 'Ball' } }] };
  assert.deepEqual(createInput.parse(full), full);
  // Steps have no count limit, only the budget for their parameters together.
  assert.ok(createInput.safeParse({ id, steps: Array(9).fill({ command: 'doc.info', params: {} }) }).success);
  for (const extra of [
    { assetId: animationWrite.assetId }, { path: 'in/source.anicraft' }, { name: 'a/b' }, { width: 0 }, { height: 8193 }, { fps: 121 },
    { steps: Array(5).fill({ command: 'text.create', params: { text: '界'.repeat(36_000) } }) },
    { steps: [{ command: 'layer.new', params: { name: '/etc/passwd' } }] },
    { steps: [{ command: 'file.export_video', params: {} }] },
    { steps: [{ command: 'text.create', params: { ffmpeg: 'x' } }] },
  ]) assert.equal(createInput.safeParse({ id, ...extra }).success, false, JSON.stringify(extra));
  const imported = createInput.safeParse({ id, steps: [{ command: videoImportCommands[0], params: {} }] });
  assert.match(imported.error?.issues[0]?.message ?? '', /create the document first/);
});
