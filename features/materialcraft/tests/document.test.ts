import assert from 'node:assert/strict';
import test from 'node:test';
import { documentDigest } from '@sanaa/contracts';
import { decode, encode, keyedEditor } from '@sanaa/craft/testing/keyed';
import { createEditorDocument } from '../ui/document.js';

/**
 * MaterialCraft with its packages, the last one opened being active. A file with the name of an open package is not read
 * again, and the Home window takes no shortcut.
 */
function materialcraft({ home = false, closeAll = true } = {}) {
  const state = { home, focused: '', asking: false };
  /** Packages the owner changed and has not saved: Close all asks before closing any. */
  const unsaved = new Set<string>();
  const packages = new Map<string, string>();
  const keys: string[] = [];
  let active = '';
  const shortcuts: Record<string, () => void> = {
    'C+o': () => { if (!state.home && !state.asking) page.pick(); },
    'C+s': () => {
      if (state.home || state.asking || !active) return;
      unsaved.delete(active);
      page.download(active, encode(packages.get(active)!));
    },
    'C+A+S+K': () => {
      if (!closeAll) return;
      if (unsaved.size) state.asking = true;
      else { packages.clear(); active = ''; }
    },
    Escape: () => { state.asking = false; },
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
  Object.assign(page.view, {
    localStorage: { getItem: () => 'showHome = true\nhome = ' + home + '\n[shortcutOverrides]\n"ui.closeAll" = "Ctrl+Alt+Shift+K"\n' },
  });
  /** The owner's own edit of an open package, which then is the one worked in. */
  const edit = (name: string, text: string) => { packages.set(name, text); unsaved.add(name); active = name; };
  return { page, packages, keys, state, edit, show: (name: string) => { active = name; }, editor: createEditorDocument(page.frame) };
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

async function filed(editor: ReturnType<typeof materialcraft>['editor']) {
  await editor.save();
  editor.filed!();
}
const stone = (text: string) => ({ name: 'Stone.mcraft', bytes: encode(text) });

test('with the front package filed and no other changed, every package is closed and the page may go', async () => {
  const { packages, editor } = materialcraft();
  await editor.open(file('one'));
  await editor.open(stone('two'));
  await filed(editor);
  await editor.release!();
  await assert.rejects(editor.save(), /reloading/);
  assert.equal(packages.has('Wood.mcraft'), false);
});

test('a changed package behind the front one keeps the page, with every package in it', async () => {
  const { packages, state, edit, show, editor } = materialcraft();
  await editor.open(file('one'));
  await editor.open(stone('two'));
  edit('Wood.mcraft', 'one, changed');
  show('Stone.mcraft');
  await filed(editor);
  await assert.rejects(editor.release!(), { block: 'other-documents' });
  assert.deepEqual([...packages], [['Wood.mcraft', 'one, changed'], ['Stone.mcraft', 'two']]);
  assert.equal(state.asking, false, 'The question is taken down again.');
});

test('a package Studio read but never filed keeps the page, though MaterialCraft counts it as saved', async () => {
  const { edit, show, editor } = materialcraft();
  await editor.open(file('one'));
  await editor.open(stone('two'));
  edit('Wood.mcraft', 'one, changed');
  // A look saves the front package, and files nothing.
  await editor.save();
  show('Stone.mcraft');
  await filed(editor);
  await assert.rejects(editor.release!(), { block: 'other-documents' });
});

test('after a swap, filing the edited package is enough', async () => {
  const { editor } = materialcraft();
  await editor.open(file('one'));
  await editor.replace({ expected: await documentDigest(encode('one')), next: file('two') });
  await filed(editor);
  await editor.release!();
});

test('where Close all does not answer its shortcut, the page stays', async () => {
  const { packages, editor } = materialcraft({ closeAll: false });
  await editor.open(file('one'));
  await filed(editor);
  await assert.rejects(editor.release!(), { block: 'unchecked' });
  assert.equal(packages.size, 1);
});

test('the page stays while the front package is not the one filed', async () => {
  const { edit, editor } = materialcraft();
  await editor.open(file('one'));
  await filed(editor);
  edit('Wood.mcraft', 'one, changed');
  await assert.rejects(editor.release!(), { block: 'unconfirmed' });
});
