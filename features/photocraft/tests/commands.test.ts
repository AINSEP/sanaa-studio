import { searchCatalog } from '@sanaa/craft/catalog';
import { historyCommands, limits, words } from '@sanaa/craft/hygiene';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import unavailable from '../catalog/0.24.6.unavailable.json' with { type: 'json' };
import { Refusal } from '@sanaa/contracts';
import { anyCommandInput, commandIds, runCommandInput } from '../contracts.js';
import { allCatalogs, catalogFor, listingFor } from '../src/catalog.js';
import { checkSteps, runCommandRequest } from '../src/command-checks.js';
import { engineOutput, outputLimits } from '@sanaa/craft/output';

type Step = { command: string; params: Record<string, unknown> };
const catalog = catalogFor('0.24.6');
assert.ok(catalog);
const refuses = (steps: Step[], pattern: RegExp) => assert.throws(
  () => checkSteps(steps),
  (error: unknown) => error instanceof Refusal && error.code === 'invalid_input' && pattern.test(error.message),
  JSON.stringify(steps).slice(0, 200),
);
const passes = (steps: Step[]) => assert.doesNotThrow(() => checkSteps(steps), JSON.stringify(steps).slice(0, 200));
const bytes = (text: string) => new TextEncoder().encode(text).length;

test('every committed catalog lists sorted, unique commands with no allow or block marks', () => {
  assert.ok(catalog, 'The 0.24.6 catalog is committed.');
  // The one mark is the reason on a command which cannot run here; it blocks nothing.
  const cannotRun = new Set([...unavailable.groups.flatMap(group => group.ids), ...historyCommands]);
  for (const { version, commands } of allCatalogs()) {
    assert.ok(commands.length > 0, version);
    const ids = commands.map(command => command.id);
    assert.deepEqual(ids, [...ids].sort((left, right) => (left < right ? -1 : 1)), 'IDs are sorted.');
    assert.equal(new Set(ids).size, ids.length, 'IDs are unique.');
    for (const command of commands) {
      const keys = ['id', 'label', 'params', ...(cannotRun.has(command.id) ? ['unavailable'] : [])];
      assert.deepEqual(Object.keys(command).sort(), keys, command.id);
    }
  }
  assert.equal(catalog.commands.length, 961, 'The 0.24.6 catalog lists every command PhotoCraft offers.');
  for (const id of commandIds) assert.ok(catalog.byId.has(id), id + ' is a typed command PhotoCraft offers.');
});

test('undo, redo and history steps are refused toward photo.document.revert, and listed as unable to run', () => {
  const offered = ['edit.undo', 'edit.redo', 'history.undo', 'history.redo', 'history.stepBackward', 'history.stepForward',
    'history.selectState', 'history.deleteState'];
  for (const id of offered) {
    refuses([{ command: 'layer.duplicate', params: {} }, { command: id, params: {} }], /^Step 2 .*photo\.document\.revert/);
    assert.match(catalog.byId.get(id)?.unavailable ?? '', /photo\.document\.revert/, id);
    const request = { id: randomUUID(), assetId: randomUUID(), steps: [{ command: id, params: {} }], format: 'png' };
    assert.match(runCommandRequest.safeParse(request).error?.message ?? '', /photo\.document\.revert/, id);
  }
});

test('every command ID but the history ones passes the checks, formerly blocked and unknown ones included', () => {
  const formerlyBlocked = [
    'file.close', 'prefs.set', 'actions.play', 'plugin.run', 'image.canvasSize', 'image.imageSize', 'type.fonts', 'layer.list',
    'document.pixel', 'edit.copy', 'layer.duplicate', 'image.mode.rgb',
  ];
  for (const id of formerlyBlocked) {
    assert.ok(catalog.byId.has(id), id + ' is in the catalog.');
    passes([{ command: id, params: {} }]);
  }
  for (const { id } of catalog.commands) {
    if (historyCommands.has(id)) refuses([{ command: id, params: {} }], /photo\.document\.revert/);
    else passes([{ command: id, params: {} }]);
  }
  passes([{ command: 'no.such.command', params: {} }]);
  const copy = { command: 'layer.duplicate', params: {} };
  passes([copy, copy, copy, copy, copy]);
  passes([{ command: 'image.mode.rgb', params: { profile: 'sRGB IEC61966-2.1' } }]);
  passes([{ command: 'image.mode.rgb', params: { profile: 'Display P3.icc' } }]);
  for (const key of ['path', 'file', 'mapPath', 'url', 'src', 'folder', 'profileFile']) passes([{ command: 'filter.distort.displace', params: { [key]: 'map' } }]);
});

test('text values that are absolute paths, climb with "..", or are links are refused, wherever they sit outside free text', () => {
  for (const value of ['/etc/hosts', ' /tmp/x', '~', '~/Pictures/a.png', '~root/x', 'C:\\Windows\\x.dll', 'c:/x.png', '\\\\server\\share\\x']) {
    refuses([{ command: 'layer.import', params: { from: value } }], /absolute path in "from"/);
  }
  for (const value of ['..', '../x.png', 'a/../b', 'a\\..\\b', 'x/..']) {
    refuses([{ command: 'layer.import', params: { from: value } }], /"\.\." path segment in "from"/);
  }
  for (const value of ['http://example.com/x.png', 'see https://a.b', 'file:///etc/hosts', 'file:x', 'data:image/png;base64,AAAA', 'smb://h/s', 'JavaScript:alert(1)', 'ftp://h', 'custom-scheme://x']) {
    refuses([{ command: 'layer.import', params: { from: value } }], /link in "from"/);
  }
  refuses([{ command: 'filter.distort.displace', params: { options: [{ nested: { anything: '/etc/hosts' } }] } }], /absolute path in "anything"/);
  refuses([{ command: 'filter.distort.displace', params: { list: [['ok', 'https://x.y']] } }], /link in "list"/);
  refuses([{ command: 'image.adjustments.invert', params: {} }, { command: 'layer.import', params: { from: '../../secret.png' } }], /^Step 2 \(layer\.import\) passes a "\.\."/);
  for (const value of ['a/b and c\\d', 'wait...', 'v1..2', 'Note: data: 5', '~5 px', 'ratio 1:2', 'Hello, world', 'C: drive']) {
    passes([{ command: 'layer.import', params: { from: value } }]);
  }
});

test('free text keeps paths and links: a text layer may say "visit https://example.com ../x"', () => {
  const words = 'visit https://example.com ../x';
  passes([{ command: 'type.create', params: { x: 10, y: 20, text: words } }]);
  passes([{ command: 'type.edit', params: { replace: { start: 0, end: 4, text: '/etc/hosts' } } }]);
  for (const key of ['contents', 'string', 'name', 'Name', 'label', 'title', 'caption', 'comment', 'description', 'altText', 'layerText']) {
    passes([{ command: 'layer.properties', params: { [key]: words } }]);
    passes([{ command: 'layer.properties', params: { [key]: ['~/Pictures', 'file:x'] } }]);
  }
  for (const key of ['texture', 'textPath', 'nameFile', 'context']) refuses([{ command: 'layer.properties', params: { [key]: words } }], /link in/);
  refuses([{ command: 'type.create', params: { text: 'safe\u202Eexe' } }], /hidden/);
  refuses([{ command: 'type.create', params: { text: 'ok', font: 'file:///etc/hosts' } }], /link in "font"/);
});

test('path hygiene applies to filesystem-path parameters, not document paths or profile names', () => {
  passes([{ command: 'path.set', params: { path: { subpaths: [{ closed: true, op: 'combine', knots: [[0, 0]] }], fillRule: '/document-rule', inverted: false } } }]);
  passes([{ command: 'shape.create', params: { kind: 'path', path: { subpaths: [] } } }]);
  passes([{ command: 'layer.vectorMask.edit', params: { layer: randomUUID(), path: { subpaths: [] } } }]);
  passes([{ command: 'layer.newAdjustmentLayer.brightnessContrast', params: { path: '/Saved path' } }]);
  passes([{ command: 'image.mode.rgb', params: { profile: 'sRGB IEC61966-2.1' } }]);
  passes([{ command: 'edit.assignProfile', params: { profile: 'Adobe RGB (1998)' } }]);
  passes([{ command: 'edit.profileInfo', params: { profile: 'srgb' } }]);
  passes([{ command: 'actions.replace', params: { data: '/9j/4AAQSkZJRg==' } }]);
  refuses([{ command: 'actions.load', params: { path: '/etc/actions.atn' } }], /absolute path in "path"/);
  refuses([{ command: 'layer.exportAs', params: { path: '~/out.png' } }], /absolute path in "path"/);
  refuses([{ command: 'filter.distort.displace', params: { mapPath: '/etc/hosts' } }], /absolute path in "mapPath"/);
  for (const [command, params] of [
    ['edit.profileInfo', { profile: '/etc/profile.icc' }],
    ['actions.replace', { path: '/etc/actions.atn' }],
    ['layer.layerStyle.contours.load', { path: '/etc/contours.shc' }],
    ['layer.quickExportAsPng', { path: '/etc/out.png' }],
    ['measurementLog.export', { path: '/etc/measurements.csv' }],
  ] as const) {
    assert.ok(catalog.byId.has(command), command + ' is in the catalog.');
    refuses([{ command, params }], new RegExp(`absolute path in "${Object.keys(params)[0]}"`));
  }
});

test('steps are refused when too large, too deep, or carrying hidden characters', () => {
  refuses([{ command: 'type.create', params: { text: 'x'.repeat(121 * 1024) } }], /120 KB/);
  let deep: Record<string, unknown> = { value: 1 };
  for (let level = 0; level < 81; level++) deep = { deeper: deep };
  refuses([{ command: 'type.create', params: deep }], /nests parameters more than 80 levels/);
  const hiddenValues = [
    'safe\u202Eexe.png', 'zero\u200Bwidth', 'nul\u0000', 'bell\u0007', 'c1\u0085', 'line\u2028sep', 'para\u2029sep', 'bom\uFEFF',
    'lone \uD800 high', 'lone \uDC00 low', 'filler\u3164', 'half\uFFA0', 'cgj\u034F', 'jamo\u115F\u1160', 'khmer\u17B4', 'mongol\u180E',
    'vs\uFE0F', 'vs\uFE00', 'ivs\u{E0100}', 'ivs\u{E01EF}', 'tag\u{E0041}', 'cr\r',
  ];
  for (const text of hiddenValues) refuses([{ command: 'type.create', params: { text } }], /hidden/);
  for (const key of ['te\u200Bxt', 'tab\tkey', 'new\nline', 'lone\uD800', 'sep\u2028']) refuses([{ command: 'type.create', params: { [key]: 'a' } }], /hidden/);
  refuses([{ command: 'layer\u200B.new', params: {} }], /hidden or control characters in its ID/);
  passes([{ command: 'type.create', params: { text: 'line one\nline two\ttab' } }]);
  passes([{ command: 'type.create', params: { text: 'smile \uD83D\uDE00, caf\u00E9, \u65E5\u672C' } }]);
});

test('sizes over 163840 and scales over 20000 are refused, and the steps may carry at most 512 KB together', () => {
  assert.deepEqual(limits, { size: 163_840, scale: 20_000 });
  passes([{ command: 'select.rect', params: { x: 0, y: 0, width: 16_384, height: 16_384 } }]);
  passes([{ command: 'image.canvasSize', params: { width: 12_000, height: 9000 } }]);
  refuses([{ command: 'select.rect', params: { x: 0, y: 0, width: 163_841, height: 10 } }], /"width" to 163841; Sanaa allows at most 16384/);
  refuses([{ command: 'image.imageSize', params: { width: 1_000_000, height: 1_000_000 } }], /"width" to 1000000/);
  refuses([{ command: 'layer.layerStyle.dropShadow', params: { distance: -200_000 } }], /"distance"/);
  refuses([{ command: 'select.quick', params: { brushSize: [100, 1_000_000] } }], /"brushSize" to 1000000/);
  passes([{ command: 'edit.fill', params: { scale: 20_000 } }]);
  refuses([{ command: 'edit.fill', params: { scale: 20_001 } }], /"scale" to 20001; Sanaa allows at most 20000/);
  refuses([{ command: 'type.setStyle', params: { horizontalScale: 50_000 } }], /horizontalScale/);
  refuses([{ command: 'view.zoom', params: { zoomPercent: 30_000 } }], /zoomPercent/);
  assert.deepEqual(words('sourceFILE'), ['source', 'file']);
  assert.deepEqual(words('HTMLHref'), ['html', 'href']);
  const big = { command: 'type.create', params: { text: 'x'.repeat(110 * 1024) } };
  passes([big, big]);
  refuses([big, big, big, big, big], /512 KB/);
});

test('the run_command schema refuses bad steps itself, so no approval card is shown for them', () => {
  const parse = (steps: unknown) => runCommandRequest.safeParse({ id: randomUUID(), assetId: randomUUID(), steps });
  assert.equal(parse([{ command: 'filter.blur.gaussianBlur', params: { radius: 2 } }]).success, true);
  assert.equal(parse([{ command: 'file.close', params: {} }]).success, true, 'A formerly blocked command reaches approval.');
  assert.equal(parse([{ command: 'no.such.command', params: {} }]).success, true, 'An unknown ID reaches the engine, which refuses it.');
  const cases: [unknown, string, RegExp][] = [
    [[{ command: 'image.adjustments.invert', params: {} }, { command: 'filter.distort.displace', params: { mapPath: '/etc/hosts' } }], 'steps/1/params/mapPath', /Step 2 .* absolute path/],
    [[{ command: 'layer.import', params: { from: 'https://example.com/x.png' } }], 'steps/0/params/from', /link/],
    [[{ command: 'type.create', params: { text: 'a\u202Eb' } }], 'steps/0/params/text', /hidden/],
    [[{ command: 'image.canvasSize', params: { width: 1_000_000, height: 1_000_000 } }], 'steps/0/params/width', /at most 163840/],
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

test('the steps input shape is bounded and kept apart from typed commands', () => {
  const step = { command: 'image.adjustments.invert', params: {} };
  const parse = (input: object) => runCommandInput.safeParse({ id: randomUUID(), assetId: randomUUID(), ...input }).success;
  assert.equal(parse({ steps: [step] }), true);
  assert.equal(parse({ steps: [step], format: 'webp' }), true);
  assert.equal(parse({ steps: [] }), false);
  assert.equal(parse({ steps: Array.from({ length: 20 }, () => step) }), true);
  assert.equal(parse({ steps: [step], command: 'image.adjustments.invert', params: {} }), false, 'A call is either typed or steps.');
  assert.equal(parse({ steps: [{ ...step, extra: 1 }] }), false);
  assert.equal(anyCommandInput.safeParse({ id: randomUUID(), assetId: randomUUID(), steps: [step], format: 'tiff' }).success, false);
});

test('catalog search matches every word in ID or label and pages by the last ID; another engine version lists the newest catalog', () => {
  const rows = [{ id: 'a.blur', label: 'Blur' }, { id: 'b.blur.more', label: 'Blur More' }, { id: 'c.sharpen', label: 'Sharpen' }, { id: 'd.blur', label: 'Motion Blur' }];
  const first = searchCatalog(rows, { query: 'BLUR', limit: 2 });
  assert.deepEqual(first.rows.map(row => row.id), ['a.blur', 'b.blur.more']);
  assert.equal(first.next, 'b.blur.more');
  const second = searchCatalog(rows, { query: 'blur', cursor: first.next!, limit: 2 });
  assert.deepEqual(second.rows.map(row => row.id), ['d.blur']);
  assert.equal(second.next, null);
  assert.deepEqual(searchCatalog(rows, { query: 'motion blur', limit: 5 }).rows.map(row => row.id), ['d.blur']);
  assert.equal(searchCatalog(rows, { limit: 50 }).rows.length, 4);
  assert.equal(catalogFor('9.9.9'), undefined, 'No catalog is committed for 9.9.9.');
  assert.equal(listingFor('9.9.9').version, '0.24.6', 'It lists the newest committed catalog instead.');
  assert.equal(listingFor('0.24.6'), catalog);
});

test('engine output loses hidden characters and is cut to 40 KB a step and 160 KB in all, never mid-character', () => {
  const steps = Array.from({ length: 6 }, (_, index) => ({ command: 'layer.list' + index, params: {} }));
  const clean = engineOutput(steps.slice(0, 1), ['{"name":"Lay\u202Eer\u200B\u0007 1"}\r\nnext\tline\n']);
  assert.deepEqual(clean, [{ command: 'layer.list0', text: '{"name":"Layer 1"}\nnext\tline\n' }]);
  const texts = engineOutput(steps, steps.map(() => '\u65E5'.repeat(20_000)));
  assert.equal(texts.length, 6);
  for (const { text } of texts) {
    assert.ok(bytes(text) <= outputLimits.stepBytes, 'At most 40 KB a step.');
    assert.ok(!text.includes('\uFFFD'), 'No character is split.');
  }
  assert.match(texts[0]!.text, /…\[cut\]$/);
  assert.ok(texts.reduce((sum, { text }) => sum + bytes(text), 0) <= outputLimits.totalBytes, 'At most 160 KB in all.');
  assert.equal(texts[5]!.text, '', 'Steps past the total keep nothing.');
  assert.deepEqual(engineOutput(steps.slice(0, 2), ['ok']), [{ command: 'layer.list0', text: 'ok' }, { command: 'layer.list1', text: '' }]);
});
