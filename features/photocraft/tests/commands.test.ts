import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Refusal } from '@sanaa/contracts';
import { anyCommandInput, commandIds, maxSteps, runCommandInput } from '../contracts.js';
import { allCatalogs, catalogFor, searchCatalog } from '../src/catalog.js';
import { checkSteps, runCommandRequest, words } from '../src/command-checks.js';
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
  for (const id of commandIds) assert.ok(catalog.byId.has(id), id + ' is a typed command PhotoCraft offers.');
  for (const id of ['image.crop', 'image.imageSize']) assert.match(catalog.byId.get(id)?.reason ?? '', /typed image\.crop and image\.imageSize/, id + ' runs typed only.');
});

test('commands that can grow the canvas, only read, write metadata or use the font store are blocked', () => {
  const blockedIds = [
    'image.imageSize', 'image.canvasSize', 'image.crop', 'image.perspectiveCrop', 'image.revealAll', 'image.rotation.arbitrary', 'image.mode.bitmap',
    'edit.transform', 'edit.transform.again', 'edit.transform.againCopy', 'edit.transform.warp', 'edit.contentAwareScale', 'edit.puppetWarp',
    'path.transform', 'select.transformSelection', 'paint.transformSymmetry', 'paint.contentAwareMove', 'cloneSource.set', 'shape.create',
    'layer.artboard.set', 'layer.new.artboard', 'layer.new.artboardFromLayers', 'layer.new.frame', 'layer.frame.convert', 'layer.selectInRect',
    'type.fonts', 'type.resolveMissingFonts', 'type.replaceAllMissingFonts', 'layer.xmpMetadata', 'notes.add', 'notes.set', 'count.add',
    'image.analysis.info', 'document.inspect', 'document.pixel', 'document.sampleColor', 'layer.list', 'channel.list', 'type.info',
    'image.adjustments.colorLookup.list', 'edit.profileInfo', 'image.detectFaces', 'edit.checkSpelling', 'history.options',
  ];
  for (const id of blockedIds) assert.equal(classifyCommand(id).allowed, false, id);
  for (const id of ['edit.transform.flipHorizontal', 'edit.transform.rotate90Cw', 'image.imageRotation.180', 'image.trim', 'layer.duplicate', 'layer.replaceAdjustment', 'layer.frame.setContent', 'select.rect']) {
    assert.equal(classifyCommand(id).allowed, true, id);
  }
});

test('catalog steps are refused when unknown, blocked, or when a parameter names a file, link or folder', () => {
  passes([{ command: 'filter.blur.gaussianBlur', params: { radius: 2 } }, { command: 'image.adjustments.invert', params: {} }]);
  refuses([{ command: 'no.such.command', params: {} }], /Step 1 .* is not a PhotoCraft 0\.24\.5 command/);
  refuses([{ command: 'image.adjustments.invert', params: {} }, { command: 'file.close', params: {} }], /Step 2 \(file\.close\) is blocked/);
  const keys = [
    'path', 'FILE', 'files', 'folder', 'dir', 'directory', 'url', 'URI', 'mapPath', 'profileFile', 'outputFolder', 'linkUrl', 'source_path', 'icc-file',
    'paths', 'filename', 'fileNames', 'filePaths', 'ImageURL', 'src', 'imgSrc', 'href', 'dirs', 'directories', 'uris', 'lut.file',
  ];
  for (const key of keys) {
    refuses([{ command: 'filter.blur.gaussianBlur', params: { [key]: 'x' } }], /file, folder or link/);
  }
  refuses([{ command: 'filter.blur.gaussianBlur', params: { options: [{ nested: { path: 'x' } }] } }], /file, folder or link/);
  refuses([{ command: 'filter.blur.gaussianBlur', params: { options: [[{ nested: [{ sourceUrl: 'x' }] }]] } }], /file, folder or link/);
  for (const key of ['profile', 'profiles', 'filter', 'dither', 'urgent']) assert.ok(!words(key).some(word => ['path', 'file', 'url', 'src'].includes(word)), key);
  assert.deepEqual(words('sourceFILE'), ['source', 'file']);
  assert.deepEqual(words('HTMLHref'), ['html', 'href']);
  passes([{ command: 'image.mode.rgb', params: { profile: 'srgb' } }]);
  passes([{ command: 'edit.convertToProfile', params: { profile: 'display-p3', intent: 'perceptual' } }]);
  for (const profile of ['/etc/hosts', 'sRGB IEC61966-2.1', 'Display P3.icc', '~/p.icc']) {
    refuses([{ command: 'image.mode.rgb', params: { profile } }], /built-in profiles/);
  }
  passes([{ command: 'type.create', params: { text: 'a/b and c\\d' } }]);
});

test('catalog steps are refused when too large, too deep, or carrying hidden characters', () => {
  refuses([{ command: 'type.create', params: { text: 'x'.repeat(17 * 1024) } }], /16 KB/);
  let deep: Record<string, unknown> = { value: 1 };
  for (let level = 0; level < 9; level++) deep = { deeper: deep };
  refuses([{ command: 'type.create', params: deep }], /nests parameters more than 8 levels/);
  const hiddenValues = [
    'safe\u202Eexe.png', 'zero\u200Bwidth', 'nul\u0000', 'bell\u0007', 'c1\u0085', 'line\u2028sep', 'para\u2029sep', 'bom\uFEFF',
    'lone \uD800 high', 'lone \uDC00 low', 'filler\u3164', 'half\uFFA0', 'cgj\u034F', 'jamo\u115F\u1160', 'khmer\u17B4', 'mongol\u180E',
    'vs\uFE0F', 'vs\uFE00', 'ivs\u{E0100}', 'ivs\u{E01EF}', 'tag\u{E0041}', 'cr\r',
  ];
  for (const text of hiddenValues) refuses([{ command: 'type.create', params: { text } }], /hidden/);
  for (const key of ['te\u200Bxt', 'tab\tkey', 'new\nline', 'lone\uD800', 'sep\u2028']) refuses([{ command: 'type.create', params: { [key]: 'a' } }], /hidden/);
  passes([{ command: 'type.create', params: { text: 'line one\nline two\ttab' } }]);
  passes([{ command: 'type.create', params: { text: 'smile \uD83D\uDE00, caf\u00E9, \u65E5\u672C' } }]);
});

test('catalog steps are refused when a size or scale is over Sanaa\'s limits, when they copy layers too often, or over 32 KB together', () => {
  passes([{ command: 'select.rect', params: { x: 0, y: 0, width: 8192, height: 8192 } }]);
  refuses([{ command: 'select.rect', params: { x: 0, y: 0, width: 8193, height: 10 } }], /"width" to 8193; Sanaa allows at most 8192/);
  refuses([{ command: 'layer.layerStyle.dropShadow', params: { distance: -9000 } }], /"distance"/);
  refuses([{ command: 'select.quick', params: { brushSize: [100, 100000] } }], /"brushSize" to 100000/);
  passes([{ command: 'edit.fill', params: { scale: 1000 } }]);
  refuses([{ command: 'edit.fill', params: { scale: 5000 } }], /"scale" to 5000; Sanaa allows at most 1000/);
  refuses([{ command: 'type.setStyle', params: { horizontalScale: 2000 } }], /horizontalScale/);
  const copy = { command: 'layer.duplicate', params: {} };
  passes([copy, copy]);
  refuses([copy, copy, copy], /At most 2 steps may duplicate/);
  const big = { command: 'type.create', params: { text: 'x'.repeat(12 * 1024) } };
  passes([big, big]);
  refuses([big, big, big], /32 KB/);
});

test('the run_command schema refuses bad steps itself, so no approval card is shown for them', () => {
  const parse = (steps: unknown) => runCommandRequest.safeParse({ id: randomUUID(), assetId: randomUUID(), steps });
  assert.equal(parse([{ command: 'filter.blur.gaussianBlur', params: { radius: 2 } }]).success, true);
  const cases: [unknown, string, RegExp][] = [
    [[{ command: 'file.close', params: {} }], 'steps/0/command', /Step 1 \(file\.close\) is blocked/],
    [[{ command: 'no.such.command', params: {} }], 'steps/0/command', /not a command Sanaa has reviewed/],
    [[{ command: 'image.adjustments.invert', params: {} }, { command: 'filter.distort.displace', params: { mapPath: '/etc/hosts' } }], 'steps/1/params/mapPath', /Step 2 .* names a file/],
    [[{ command: 'type.create', params: { text: 'a\u202Eb' } }], 'steps/0/params/text', /hidden/],
    [[{ command: 'image.canvasSize', params: { width: 100000, height: 100000 } }], 'steps/0/command', /canvas/],
  ];
  for (const [steps, path, pattern] of cases) {
    const result = parse(steps);
    assert.equal(result.success, false, path);
    const issue = result.error?.issues.find(item => item.code === 'custom');
    assert.equal(issue?.path.join('/'), path);
    assert.match(issue?.message ?? '', pattern);
  }
  assert.equal(runCommandRequest.safeParse({ id: randomUUID(), assetId: randomUUID(), command: 'image.crop', params: { x: 0, y: 0, width: 10, height: 10 } }).success, true, 'Typed commands keep their own schema.');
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
