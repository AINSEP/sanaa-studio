import assert from 'node:assert/strict';
import test from 'node:test';
import { documentDigest } from '@sanaa/contracts';
import { decode, encode, keyedEditor } from '@sanaa/craft/testing/keyed';
import { createEditorDocument } from '../ui/document.js';

/**
 * MaterialCraft with its packages, the last one opened being active. A file with the name of an open package is not read
 * again, and the Home window takes no shortcut.
 */
function materialcraft({ home = false } = {}) {
  const state = { home, focused: '' };
  const packages = new Map<string, string>();
  const keys: string[] = [];
  let active = '';
  const shortcuts: Record<string, () => void> = {
    'C+o': () => { if (!state.home) page.pick(); },
    'C+s': () => { if (!state.home && active) page.download(active, encode(packages.get(active)!)); },
    'S+Tab': () => { if (state.home) state.focused = 'close'; },
    ' ': () => { if (state.focused === 'close') state.home = false; },
  };
  const page = keyedEditor({
    pressed(combo) { keys.push(combo); shortcuts[combo]?.(); },
    opened: ({ name, bytes }) => {
      if (!packages.has(name)) packages.set(name, decode(bytes));
      active = name;
    },
  });
  Object.assign(page.view, { localStorage: { getItem: () => 'showHome = true\nhome = ' + home + '\n' } });
  return { page, packages, keys, state, editor: createEditorDocument(page.frame) };
}

const file = (text: string) => ({ name: 'Wood.mcraft', bytes: encode(text) });

test('a swap opens the edited package beside the earlier one, under a name of its own, and it is the active one', async () => {
  const { packages, keys, editor } = materialcraft();
  await editor.open(file('one'));
  const result = await editor.replace({ expected: await documentDigest(encode('one')), next: file('two') });
  assert.ok(result.replaced);
  assert.equal(decode(result.saved.bytes), 'two');
  assert.equal(result.saved.name, 'Wood.mcraft');
  assert.deepEqual([...packages], [['Wood.mcraft', 'one'], ['Wood (2).mcraft', 'two']]);
  assert.ok(!keys.includes('C+w'));
});

test('the Home window is closed only when a shortcut was not taken and it is recorded as open', async () => {
  const { keys, editor } = materialcraft({ home: true });
  await editor.open(file('one'));
  assert.deepEqual(keys, ['C+o', 'S+Tab', ' ', 'C+o']);
  const closed = materialcraft();
  await closed.editor.open(file('one'));
  assert.deepEqual(closed.keys, ['C+o']);
});

test('a package that asks where to be saved has its question taken down again', async () => {
  const { keys, editor } = materialcraft();
  await assert.rejects(editor.save(), /did not hand over a file/);
  assert.deepEqual(keys, ['C+s', 'Escape']);
});

test('a capture hides the system save dialog and puts it back', async () => {
  const { page, editor } = materialcraft();
  const picker = page.view.showSaveFilePicker;
  await editor.open(file('one'));
  await editor.save();
  assert.equal(page.view.showSaveFilePicker, picker);
});

test('the owner is listened to only once MaterialCraft reports loaded', async () => {
  const { page, editor } = materialcraft();
  page.elements.set('materialcraft_loading', {});
  let changes = 0;
  editor.watch!({ changed: () => { changes += 1; }, saveRequested: () => undefined });
  const loading = editor.loaded!();
  page.touch('pointerup');
  assert.equal(changes, 0);
  page.elements.delete('materialcraft_loading');
  assert.equal(await loading, true);
  page.touch('pointerup');
  assert.equal(changes, 1);
});

test('the owner is not listened to when MaterialCraft failed to load', async () => {
  const { page, editor } = materialcraft();
  page.view.document.getElementById = () => { throw new Error('MaterialCraft has stopped.'); };
  let changes = 0;
  editor.watch!({ changed: () => { changes += 1; }, saveRequested: () => undefined });
  assert.equal(await editor.loaded!(), false);
  page.touch('pointerup');
  assert.equal(changes, 0);
});
