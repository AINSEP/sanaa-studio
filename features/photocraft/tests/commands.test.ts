import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { anyCommandInput, commandIds, maxSteps, runCommandInput } from '../contracts.js';
import { allCatalogs, catalogFor, searchCatalog } from '../src/catalog.js';
import { checkSteps } from '../src/command-checks.js';
import { classifyCommand } from '../src/command-policy.js';

const catalog = catalogFor('0.24.5')!;
const refuses = (steps: { command: string; params: Record<string, unknown> }[], pattern: RegExp) => assert.throws(
  () => checkSteps(steps, catalog),
  (error: unknown) => error instanceof Refusal && error.code === 'invalid_input' && pattern.test(error.message),
  JSON.stringify(steps).slice(0, 200),
);
const passes = (steps: { command: string; params: Record<string, unknown> }[]) => assert.doesNotThrow(() => checkSteps(steps, catalog));

test('every committed catalog entry is classified, and its classification is the current policy', () => {
  assert.ok(catalog, 'The 0.24.5 catalog is committed.');
  for (const { version, commands } of allCatalogs()) {
    assert.ok(commands.length > 0, version);
    const ids = commands.map(command => command.id);
    assert.deepEqual(ids, [...ids].sort((left, right) => (left < right ? -1 : 1)), 'IDs are sorted.');
    assert.equal(new Set(ids).size, ids.length, 'IDs are unique.');
    for (const command of commands) {
      const policy = classifyCommand(command.id);
      assert.equal(command.allowed, policy.allowed, command.id + ' matches the policy; run pnpm photocraft:catalog.');
      if (!policy.allowed) {
        assert.notEqual(policy.reason, 'unreviewed', command.id + ' is unreviewed; classify it in command-policy.ts.');
        assert.equal(command.reason, policy.reason, command.id);
      } else {
        assert.equal(command.reason, undefined, command.id);
      }
    }
  }
});

test('the block-list keeps files, clipboard, presets, scripting and desktop state away from agents', () => {
  for (const id of ['file.open', 'file.save', 'file.scripts.browse', 'edit.copy', 'edit.paste', 'prefs.set', 'actions.play', 'plugin.run', 'view.zoomIn', 'layer.exportAs', 'image.duplicate', 'session.reset', 'not.a.command']) {
    assert.equal(classifyCommand(id).allowed, false, id);
  }
  for (const id of ['filter.blur.gaussianBlur', 'image.adjustments.levels', 'layer.new', 'select.all', 'history.undo', 'image.applyImage']) {
    assert.equal(classifyCommand(id).allowed, true, id);
  }
  assert.deepEqual(classifyCommand('no.such.family'), { allowed: false, reason: 'unreviewed' }, 'Unknown families are denied by default.');
  for (const id of commandIds) assert.equal(catalog.byId.get(id)?.allowed, true, id + ' is a typed command and allowed in the catalog.');
});

test('catalog steps are refused when unknown, blocked, or when a parameter names a file, link or folder', () => {
  passes([{ command: 'filter.blur.gaussianBlur', params: { radius: 2 } }, { command: 'image.adjustments.invert', params: {} }]);
  refuses([{ command: 'no.such.command', params: {} }], /Step 1 .* is not a PhotoCraft 0\.24\.5 command/);
  refuses([{ command: 'image.adjustments.invert', params: {} }, { command: 'file.close', params: {} }], /Step 2 \(file\.close\) is blocked/);
  for (const key of ['path', 'FILE', 'files', 'folder', 'dir', 'directory', 'url', 'URI', 'mapPath', 'profileFile', 'outputFolder', 'linkUrl', 'source_path', 'icc-file']) {
    refuses([{ command: 'filter.blur.gaussianBlur', params: { [key]: 'x' } }], /file, folder or link/);
  }
  refuses([{ command: 'filter.blur.gaussianBlur', params: { options: [{ nested: { path: 'x' } }] } }], /file, folder or link/);
  passes([{ command: 'image.mode.rgb', params: { profile: 'sRGB IEC61966-2.1' } }]);
  passes([{ command: 'type.create', params: { text: 'a/b and c\\d' } }]);
});

test('catalog steps are refused when too large, too deep, or carrying hidden characters', () => {
  refuses([{ command: 'type.create', params: { text: 'x'.repeat(17 * 1024) } }], /16 KB/);
  let deep: Record<string, unknown> = { value: 1 };
  for (let level = 0; level < 9; level++) deep = { deeper: deep };
  refuses([{ command: 'type.create', params: deep }], /nests parameters more than 8 levels/);
  refuses([{ command: 'type.create', params: { text: 'safe‮exe.png' } }], /hidden/);
  refuses([{ command: 'type.create', params: { ['te​xt']: 'a' } }], /hidden/);
  passes([{ command: 'type.create', params: { text: 'line one\nline two\ttab' } }]);
});

test('the catalog input shape is bounded and kept apart from typed commands', () => {
  const step = { command: 'image.adjustments.invert', params: {} };
  const parse = (input: object) => runCommandInput.safeParse({ id: randomUUID(), assetId: randomUUID(), ...input }).success;
  assert.equal(parse({ steps: [step] }), true);
  assert.equal(parse({ steps: [step], format: 'webp' }), true);
  assert.equal(parse({ steps: [] }), false);
  assert.equal(parse({ steps: Array.from({ length: maxSteps + 1 }, () => step) }), false);
  assert.equal(parse({ steps: [step], command: 'image.adjustments.invert', params: {} }), false, 'A call is either typed or catalog.');
  assert.equal(parse({ steps: [{ ...step, extra: 1 }] }), false);
  assert.equal(anyCommandInput.safeParse({ id: randomUUID(), assetId: randomUUID(), steps: [step], format: 'tiff' }).success, false);
});

test('catalog search matches every word in ID or label and pages by the last ID', () => {
  const rows = [{ id: 'a.blur', label: 'Blur' }, { id: 'b.blur.more', label: 'Blur More' }, { id: 'c.sharpen', label: 'Sharpen' }, { id: 'd.blur', label: 'Motion Blur' }];
  const first = searchCatalog(rows, { query: 'BLUR', limit: 2 });
  assert.deepEqual(first.rows.map(row => row.id), ['a.blur', 'b.blur.more']);
  assert.equal(first.next, 'b.blur.more');
  const second = searchCatalog(rows, { query: 'blur', cursor: first.next!, limit: 2 });
  assert.deepEqual(second.rows.map(row => row.id), ['d.blur']);
  assert.equal(second.next, null);
  assert.deepEqual(searchCatalog(rows, { query: 'motion blur', limit: 5 }).rows.map(row => row.id), ['d.blur']);
  assert.equal(searchCatalog(rows, { limit: 50 }).rows.length, 4);
  assert.equal(catalogFor('9.9.9'), undefined, 'An unreviewed engine version has no catalog.');
});
