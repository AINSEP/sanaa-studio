import assert from 'node:assert/strict';
import test from 'node:test';
import { engineArtifact, moduleManifest } from '@sanaa/contracts';
import { z } from 'zod';
import { filmcraftEngineArtifact, filmcraftManifest, filmToolContracts, maxSteps, runCommandInput } from '../index.js';
import { filmcraftCatalog } from '../testing/index.js';

const id = '0bcd1cd7-67a0-4e5d-b939-852c8106207f';
const assetId = 'e68d3675-df54-43b2-ab7e-ed0309285dbd';
const secondAssetId = '8982ba58-e6ef-4cc6-a4e5-b58e47b1570d';
const target = { id, assetId };
const titleStep = { command: 'script.importText', params: { name: 'Opening', text: '/etc/passwd' } };

test('the pinned engine catalog has every command in ID order', () => {
  const { commands, engine, version } = filmcraftCatalog;
  assert.equal(engine, 'filmcraft-cli');
  assert.equal(version, filmcraftEngineArtifact.version);
  assert.equal(commands.length, 748);
  const ids = commands.map(command => command.id);
  assert.deepEqual(ids, [...new Set(ids)].sort());
  for (const row of commands) {
    assert.deepEqual(Object.keys(row), ['id', 'label', 'params']);
    assert.equal(typeof row.label, 'string');
    assert.equal(typeof row.params, 'string');
  }
});

test('the manifest and schemas agree on the tools and all built-in command plans exist', () => {
  assert.deepEqual(moduleManifest.parse(filmcraftManifest).tools.slice(0, 6), Object.keys(filmToolContracts));
  const artifact = engineArtifact.parse(filmcraftEngineArtifact);
  assert.deepEqual(Object.keys(artifact.artifacts).sort(), ['darwin-arm64', 'darwin-x64', 'linux-x64']);
  const ids = new Set(filmcraftCatalog.commands.map(command => command.id));
  for (const [tool, { commands, risk, input }] of Object.entries(filmToolContracts)) {
    assert.equal(risk, tool === 'film.inspect' ? 'read' : 'write');
    assert.doesNotThrow(() => z.toJSONSchema(input, { io: 'input' }), tool);
    assert.ok(commands.length > 0, tool);
    for (const command of commands) assert.ok(ids.has(command), tool + ' uses ' + command);
  }
});

test('the six tools accept representative Library requests and reject invalid or unknown inputs', () => {
  const examples = [
    ['film.inspect', { assetId }, { assetId: '/local.mov' }],
    ['film.trim', { ...target, startSeconds: 0, endSeconds: 1.5 }, { ...target, startSeconds: 2, endSeconds: 2 }],
    ['film.concat', { id, assetIds: [assetId, secondAssetId] }, { id, assetIds: [assetId] }],
    ['film.transcode', { ...target, format: 'prores', width: 1920, quality: 0, audio: false }, { ...target, format: 'h264', quality: 101 }],
    ['film.export', { ...target, format: 'h264', range: 'custom', startSeconds: 1, endSeconds: 2 }, { ...target, format: 'h264', range: 'custom' }],
    ['film.run_command', { ...target, steps: [titleStep] }, { ...target, steps: [] }],
  ] as const;
  for (const [tool, good, bad] of examples) {
    const { input } = filmToolContracts[tool];
    assert.equal(input.safeParse(good).success, true, tool);
    assert.equal(input.safeParse(bad).success, false, tool);
    assert.equal(input.safeParse({ ...good, path: 'output.mp4' }).success, false, tool);
  }
});

function refusesStep(step: unknown, key: string, reason: RegExp) {
  const result = runCommandInput.safeParse({ ...target, steps: [step] });
  assert.ok(result.error);
  assert.ok(result.error.issues.some(issue => issue.path.join('.') === key && reason.test(issue.message)), result.error.message);
}

test('paths are checked at every depth and literal text still rejects hidden characters', () => {
  const { command } = titleStep;
  for (const name of ['/etc/passwd', '~/clip.mov', 'C:\\clip.mov', 'media/../clip.mov', 'https://example.com/clip.mov']) {
    refusesStep({ command, params: { name } }, 'steps.0.params.name', /absolute path|path segment|link/);
  }
  refusesStep({ command, params: { nested: [{ paths: ['good.mp4', 'file:outside'] }] } }, 'steps.0.params.nested.0.paths.1', /link/);
  refusesStep({ command: command + '\u200B', params: {} }, 'steps.0.command', /hidden/);
  refusesStep({ command, params: { 'na\uFE0Fme': 'Opening' } }, 'steps.0.params.na\uFE0Fme', /hidden/);
  refusesStep({ command, params: { text: 'dialogue\u202E' } }, 'steps.0.params.text', /hidden/);
  const steps = [
    { command: 'file.import', params: { paths: ['in/clip.mov'] } },
    { command, params: { name: 'Opening', text: '/etc/passwd\n\tliteral text' } },
  ];
  assert.equal(runCommandInput.safeParse({ ...target, steps }).success, true);
});

test('steps have count, byte, depth and dimension limits', () => {
  const { command } = titleStep;
  const parse = (steps: unknown) => runCommandInput.safeParse({ ...target, steps });
  assert.equal(parse(Array.from({ length: maxSteps }, () => titleStep)).success, true);
  assert.equal(parse(Array.from({ length: maxSteps + 1 }, () => titleStep)).success, false);
  refusesStep({ command, params: { text: 'é'.repeat(61_441) } }, 'steps.0.params', /120 KB/);
  const step = { command, params: { text: 'x'.repeat(110 * 1024) } };
  assert.equal(parse([step, step]).success, true);
  assert.match(parse([step, step, step, step, step]).error?.message ?? '', /512 KB/);
  let nested: unknown = null;
  for (let depth = 0; depth < 9; depth++) nested = { nested };
  assert.match(parse([{ command, params: { nested } }]).error?.message ?? '', /8 levels/);
  refusesStep({ command: 'file.newSequence', params: { width: 16_385 } }, 'steps.0.params.width', /16384/);
});
