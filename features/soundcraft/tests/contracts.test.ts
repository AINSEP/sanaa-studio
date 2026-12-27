import assert from 'node:assert/strict';
import test from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { documentToolIds } from '@sanaa/craft/document-tools';
import catalog from '../catalog/0.21.0.json' with { type: 'json' };
import { anyCommandInput, exportInput, inspectInput, mixInput, soundToolContracts, trimInput } from '../contracts.js';
import { soundcraftEngineArtifact, soundcraftManifest } from '../index.js';
import { soundToolExamples } from '../testing/index.js';

test('the headless command catalog matches the pinned engine and has sorted, unique IDs', () => {
  assert.equal(catalog.engine, 'soundcraft-cli');
  assert.equal(catalog.version, soundcraftEngineArtifact.version);
  assert.equal(catalog.commands.length, 485);
  const ids = catalog.commands.map(row => row.id);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  for (const row of catalog.commands) {
    assert.deepEqual(Object.keys(row), ['id', 'label', 'params']);
    assert.equal(typeof row.params, 'string');
    assert.ok(row.label.length > 0);
  }
});

test('the manifest declares the typed tools, job operations and pinned catalog tools', () => {
  assert.ok(moduleManifest.safeParse(soundcraftManifest).success);
  assert.ok(engineArtifact.safeParse(soundcraftEngineArtifact).success);
  assert.deepEqual(Object.keys(soundcraftEngineArtifact.artifacts).sort(), ['darwin-arm64', 'darwin-x64', 'linux-x64']);
  assert.deepEqual(soundcraftManifest.tools, [...Object.keys(soundToolContracts), 'sound.job.get', 'sound.job.cancel',
    'sound.list_commands', 'sound.describe_command', ...documentToolIds('sound')]);
  assert.deepEqual(Object.values(soundToolContracts).map(tool => tool.risk), ['read', 'write', 'write', 'write', 'write']);
  const catalogIds = new Set(catalog.commands.map(row => row.id));
  for (const [toolId, tool] of Object.entries(soundToolContracts)) {
    if (toolId === 'sound.run_command') continue;
    assert.ok('command' in tool && catalogIds.has(tool.command), toolId + ' needs a catalog command');
  }
});

test('typed requests accept catalog parameters and refuse invalid values', () => {
  const inspect = soundToolExamples['sound.inspect'];
  const trim = soundToolExamples['sound.trim'];
  const mix = soundToolExamples['sound.mix'];
  const bounce = soundToolExamples['sound.export'];
  assert.ok(inspectInput.safeParse(inspect).success);
  assert.ok(trimInput.safeParse(trim).success);
  assert.ok(mixInput.safeParse(mix).success);
  assert.ok(exportInput.safeParse(bounce).success);
  assert.ok(trimInput.safeParse({ ...trim, start: 'bars_beats:1|1|000', end: undefined }).success);
  assert.ok(mixInput.safeParse({ id: mix.id, assetId: mix.assetId, delta_db: -3 }).success);
  assert.ok(exportInput.safeParse({ ...bounce, format: 'aiff', bit_depth: '32f', fold_down: 'stereo' }).success);

  assert.equal(inspectInput.safeParse({ ...inspect, detail: 'all' }).success, false);
  assert.equal(trimInput.safeParse({ ...trim, clip: -1 }).success, false);
  assert.equal(trimInput.safeParse({ ...trim, start: undefined, end: undefined }).success, false);
  assert.equal(trimInput.safeParse({ ...trim, start: '/etc/passwd' }).success, false);
  assert.equal(mixInput.safeParse({ ...mix, db: 13 }).success, false);
  assert.equal(mixInput.safeParse({ ...mix, delta_db: 1 }).success, false);
  assert.equal(mixInput.safeParse({ ...mix, tracks: ['Vocals\uFEFF'] }).success, false);
  assert.equal(exportInput.safeParse({ ...bounce, path: 'output.wav' }).success, false);
  assert.equal(exportInput.safeParse({ ...bounce, source: '/etc/passwd' }).success, false);
  assert.equal(exportInput.safeParse({ ...bounce, format: 'mp3' }).success, false);
});

const run = soundToolExamples['sound.run_command'];
const command = soundToolContracts['sound.inspect'].command;
const step = (params: Record<string, unknown>) => ({ command, params });
const accepts = (steps: unknown[]) => anyCommandInput.safeParse({ ...run, steps }).success;

test('catalog steps check paths recursively with an exception for literal text', () => {
  assert.ok(anyCommandInput.safeParse(run).success);
  assert.ok(accepts([step({ text: ['/etc/passwd', 'See https://example.com or ../notes.'] })]));
  for (const value of ['/etc/passwd', 'C:\\Users\\mix.wav', '\\Windows', '~/mix.wav', 'audio/../mix.wav', 'file:mix.wav']) {
    const result = anyCommandInput.safeParse({ ...run, steps: [step({ options: { name: [value] } })] });
    assert.equal(result.success, false, value);
    if (!result.success) assert.deepEqual(result.error.issues[0]?.path, ['steps', 0, 'params', 'options', 'name', 0]);
  }
});

test('catalog steps reject hidden characters in IDs, keys and text', () => {
  assert.ok(accepts([step({ text: 'Verse\n\tChorus 🎵' })]));
  assert.equal(accepts([{ command: command + '\u200B', params: {} }]), false);
  assert.equal(accepts([step({ 'na\u034Fme': 'Vocals' })]), false);
  for (const character of ['\u0000', '\u202E', '\uD800', '\uFE0F', '\u{E0100}']) {
    assert.equal(accepts([step({ text: 'Vocals' + character })]), false);
  }
});

test('catalog steps enforce step count, UTF-8 budgets and parameter depth', () => {
  assert.equal(accepts([]), false);
  assert.ok(accepts(Array.from({ length: 8 }, () => step({}))));
  assert.equal(accepts(Array.from({ length: 20 }, () => step({}))), true);
  assert.equal(accepts([step({ text: 'é'.repeat(62_000) })]), false);
  const large = step({ text: 'x'.repeat(110_000) });
  assert.ok(accepts([large, large]));
  assert.equal(accepts(Array(5).fill(large)), false);

  const nested = (depth: number) => Array.from({ length: depth }).reduce<Record<string, unknown>>(value => ({ child: value }), {});
  assert.ok(accepts([step(nested(79))]));
  assert.equal(accepts([step(nested(80))]), false);
});
