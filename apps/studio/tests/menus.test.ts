import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { menuFocusIndex } from '@jini-ai/ui/browser';
import {
  editorLibraryMenu, fitItems, mainMenus, menubarKey, modulesMenu, moreMenu, studioLibraryMenu, type MenuContext, type MenuEntry,
} from '../src/shell/menus.js';
import { focusAfterMenuAction, MenuEntries } from '../src/shell/MenuButton.js';
import { activeSide, effectiveSide } from '../src/shell/column-state.js';

const noop = () => undefined;
const context = (extra: Partial<MenuContext> = {}): MenuContext => ({
  t: (key, vars) => key.replace('{version}', String(vars?.version ?? '')),
  page: {}, tabs: [], side: 'ai', hasControls: false, canBack: true, canForward: false,
  places: [{ path: '/library', label: 'Media', current: true }, { path: '/settings', label: 'Settings', current: false }],
  modules: [], version: '1.2.3', go: noop, back: noop, forward: noop, show: noop, find: noop, ...extra,
});
const show = (entry: MenuEntry) => {
  if ('separator' in entry) return '-';
  if ('heading' in entry) return '# ' + entry.heading;
  return (entry.checked ? '✓ ' : '') + entry.label + (entry.detail ? ' | ' + entry.detail : '') + (entry.disabled ? ' (off)' : '');
};

test('the menu bar lists File, Edit, View, Window and Help with what a bare page offers', () => {
  const menus = Object.fromEntries(mainMenus(context()).map(menu => [menu.label, menu.items.map(show)]));
  assert.deepEqual(menus, {
    File: ['Settings…'],
    Edit: ['Nothing to edit here (off)'],
    View: ['Controls (off)', '✓ AI'],
    Window: ['Back', 'Forward (off)', '-', '✓ Media', 'Settings'],
    Help: ['Find tools and commands', 'Activity', 'Memory', 'Version 1.2.3 (off)'],
  });
});

test('pages add their items and tabs, and the Library menu picks up an import action', () => {
  const item = (id: string, label: string) => ({ id, label, run: noop });
  const own = context({
    page: { file: [item('library.import', 'Import media'), item('export', 'Export')], edit: [item('copy', 'Copy')] },
    tabs: [{ ...item('images', 'Images'), checked: true }], side: 'controls', hasControls: true,
  });
  const [file, edit, view] = mainMenus(own).map(menu => menu.items.map(show));
  assert.deepEqual(file, ['Import media', 'Export', '-', 'Settings…']);
  assert.deepEqual(edit, ['Copy']);
  assert.deepEqual(view, ['✓ Images', '-', '✓ Controls', 'AI']);
  assert.deepEqual(studioLibraryMenu(own).map(show), ['Open the Library', 'Import media']);
  assert.deepEqual(modulesMenu(context({ modules: [{ path: '/modules/a/b', label: 'Adjust', current: false }] })).map(show), ['Adjust', '-', 'Get more modules']);
});

test('an editor\'s Library menu saves and opens, and waits while busy', () => {
  const opened: string[] = [];
  const menu = editorLibraryMenu(context(), { busy: false, files: [{ id: 'a', name: 'Dune.png', createdAt: 1 }], open: id => opened.push(id), save: noop });
  assert.deepEqual(menu.map(show), ['Save to Library', '-', '# Open from Library', 'Dune.png | ' + localTime(1)]);
  const file = menu.at(-1)!;
  assert.ok('run' in file);
  file.run();
  assert.deepEqual(opened, ['a']);
  const busy = editorLibraryMenu(context(), { busy: true, files: [], open: noop, save: noop });
  assert.deepEqual(busy.map(show), ['Save to Library (off)', '-', '# Open from Library', 'Nothing in the Library opens here (off)']);
});

const localTime = (at: number) => new Date(at).toLocaleString([], { dateStyle: 'short', timeStyle: 'medium' });

test('same-named Library entries show their local save times and keep the Library order and IDs', () => {
  const older = Date.UTC(2026, 9, 12, 23, 59, 20);
  const newer = older + 1_000;
  const files = [{ id: 'z', name: 'Dune.png', createdAt: newer }, { id: 'a', name: 'Dune.png', createdAt: older }];
  const opened: string[] = [];
  const menu = editorLibraryMenu(context(), { busy: false, files, open: id => opened.push(id), save: noop });
  const entries = menu.slice(-2);
  assert.deepEqual(entries.map(show), ['Dune.png | ' + localTime(newer), 'Dune.png | ' + localTime(older)]);
  assert.notEqual(show(entries[0]!), show(entries[1]!));
  for (const entry of entries) {
    assert.ok('run' in entry);
    entry.run();
  }
  assert.deepEqual(opened, ['z', 'a']);
});

test('More holds what did not fit, and on editor pages always the way around Studio', () => {
  assert.deepEqual(moreMenu(context(), { hidden: ['find'], editor: false, library: [] }).map(show), ['Find tools and commands']);
  const all = moreMenu(context(), { hidden: [], editor: true, library: [] }).map(show);
  assert.deepEqual(all, ['Back', 'Forward (off)', 'Find tools and commands', '-', '# Window', '✓ Media', 'Settings',
    '-', '# Help', 'Activity', 'Memory', 'Version 1.2.3 (off)']);
  const library = studioLibraryMenu(context());
  const narrow = moreMenu(context({ hasControls: true }), { hidden: ['find', 'modules', 'library', 'controls'], editor: false, library });
  assert.deepEqual(narrow.map(show), ['-', '# Modules', 'Get more modules', '-', '# Library', 'Open the Library', 'Controls', 'Find tools and commands']);
  assert.equal(new Set(narrow.map(entry => entry.id)).size, narrow.length);
});

test('choosing Save or Open from the Library gives the keyboard to the active editor frame', () => {
  const library = editorLibraryMenu(context(), { busy: false, files: [{ id: 'a', name: 'Dune.png', createdAt: 1 }], open: noop, save: noop });
  const calls: string[] = [];
  const frame = { focus: () => calls.push('frame') };
  const trigger = { focus: () => calls.push('trigger'), ownerDocument: { querySelector: (selector: string) => {
    assert.equal(selector, '.studio-editor[data-active="true"] .studio-editor-frame');
    return frame;
  } } } as unknown as HTMLButtonElement;
  for (const item of library) {
    if ('run' in item && !item.disabled) focusAfterMenuAction(item, trigger);
  }
  assert.deepEqual(calls, ['frame', 'frame']);
});

test('the finder in an editor menu remembers the trigger for when it closes', () => {
  const finder = moreMenu(context(), { hidden: [], editor: true, library: [] }).find(item => item.id === 'find');
  assert.ok(finder && 'run' in finder);
  let focused = false;
  const trigger = { focus: () => { focused = true; }, ownerDocument: {
    querySelector: () => { assert.fail('The finder should open from the menu trigger.'); },
  } } as unknown as HTMLButtonElement;
  focusAfterMenuAction(finder, trigger);
  assert.equal(focused, true);
});

test('buttons drop from the front, search first and AI last', () => {
  const widths = [24, 80, 70, 60, 30];
  assert.equal(fitItems(264, widths, 30), 0, 'Everything fits without More.');
  assert.equal(fitItems(250, [40, 70, 70, 60, 30], 20), 1);
  assert.equal(fitItems(263, widths, 30), 2, 'More takes room too, so one short button may not be enough.');
  assert.equal(fitItems(125, widths, 30), 3);
  assert.equal(fitItems(65, widths, 30), 4);
  assert.equal(fitItems(0, widths, 30), 4, 'The last button stays.');
});

test('menu keys move along the bar and within a menu', () => {
  assert.equal(menubarKey('ArrowRight', 4, 5), 0);
  assert.equal(menubarKey('ArrowLeft', 0, 5), 4);
  assert.equal(menubarKey('End', 0, 5), 4);
  assert.equal(menubarKey('ArrowDown', 0, 5), 'open');
  assert.equal(menubarKey('a', 0, 5), undefined);
  assert.equal(menuFocusIndex({ key: 'ArrowDown', current: 1, count: 2 }), 0);
});

test('menu entries are reachable menu items, with disabled and checked ones marked', () => {
  const html = renderToStaticMarkup(createElement(MenuEntries, { choose: noop, items: mainMenus(context())[2]!.items }));
  assert.match(html, /role="menuitemradio" aria-checked="false" aria-disabled="true">Controls</);
  assert.match(html, /role="menuitemradio" aria-checked="true">AI</);
  assert.doesNotMatch(html, / disabled=""/, 'A disabled button would stop the arrow keys.');
});

test('the column shows the chat on a page without controls, and only an open overlay is lit when narrow', () => {
  assert.equal(effectiveSide('controls', false), 'ai');
  assert.equal(effectiveSide('controls', true), 'controls');
  assert.equal(activeSide({ side: 'ai', open: false, narrow: true }), undefined);
  assert.equal(activeSide({ side: 'ai', open: true, narrow: true }), 'ai');
  assert.equal(activeSide({ side: 'controls', open: false, narrow: false }), 'controls');
});

test('beside an editor, where Controls has no column, its button is not filled', () => {
  assert.equal(activeSide({ side: 'controls', open: true, narrow: false, beside: true }), undefined);
  assert.equal(activeSide({ side: 'ai', open: false, narrow: false, beside: true }), 'ai');
});

test('an editor that starts its own documents lists that above Save to Library', () => {
  let made = 0;
  const menu = editorLibraryMenu(context(), { busy: false, files: [], open: noop, save: noop, create: { label: 'New material', run: () => { made += 1; } } });
  assert.deepEqual(menu.map(show).slice(0, 2), ['New material', 'Save to Library']);
  (menu[0] as { run(): void }).run();
  assert.equal(made, 1);
});
