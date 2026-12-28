import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReleaseBlocked, settingsDefaults } from '@sanaa/contracts';
import { reloadEditor, type ReloadSteps } from '../src/editor-frame/reload-rules.js';
import { EditorReloadSetting } from '../src/pages/EditorReloadSetting.js';
import type { Session } from '../src/shared/hooks.js';

/** The steps of one reload, each noted as it runs. */
function steps(change: Partial<ReloadSteps> = {}) {
  const ran: string[] = [];
  const note = <T>(name: string, value: T) => () => { ran.push(name); return Promise.resolve(value); };
  const all: ReloadSteps = {
    settingsBlock: async () => undefined, untouched: () => false, save: note('save', 'item'),
    release: note('release', undefined), reload: note('reload', undefined), reopen: async id => { ran.push('reopen ' + id); return true; },
    ...change,
  };
  return { ran, all };
}

test('the project is saved and checked before the editor is reloaded, then reopened', async () => {
  const { ran, all } = steps();
  assert.deepEqual(await reloadEditor(all), { reloaded: true });
  assert.deepEqual(ran, ['save', 'release', 'reload', 'reopen item']);
});

test('a failed save means no reload', async () => {
  for (const save of [async () => undefined, async () => { throw new Error('Offline'); }]) {
    const { ran, all } = steps({ save });
    assert.deepEqual(await reloadEditor(all), { reloaded: false, block: 'save-failed' });
    assert.deepEqual(ran, []);
  }
});

test('an editor that does not clear the check is not reloaded, and says why', async () => {
  for (const [error, block] of [
    [new ReleaseBlocked('unsaved'), 'unsaved'], [new ReleaseBlocked('other-documents'), 'other-documents'],
    [new ReleaseBlocked('unconfirmed'), 'unconfirmed'], [new Error('A dialog is open.'), 'no-answer'],
  ] as const) {
    const { ran, all } = steps({ release: async () => { throw error; } });
    assert.deepEqual(await reloadEditor(all), { reloaded: false, block });
    assert.deepEqual(ran, ['save']);
  }
});

test('nothing is saved or reloaded where a reload could not change the mode', async () => {
  const { ran, all } = steps({ settingsBlock: async () => 'other-tab', untouched: () => true });
  assert.deepEqual(await reloadEditor(all), { reloaded: false, block: 'other-tab' });
  assert.deepEqual(ran, []);
});

test('an editor nothing was done in holds nothing to save', async () => {
  const { ran, all } = steps({ untouched: () => true });
  assert.deepEqual(await reloadEditor(all), { reloaded: true });
  assert.deepEqual(ran, ['reload']);
});

test('a project that does not reopen is pointed to in the Library', async () => {
  for (const reopen of [async () => false, async () => { throw new Error('Offline'); }]) {
    const { all } = steps({ reopen });
    assert.deepEqual(await reloadEditor(all), { reloaded: true, unopened: 'item' });
  }
});

test('the setting is off until the owner turns it on, and says that undo history goes', () => {
  assert.equal(settingsDefaults.reloadEditorsOnTheme, false);
  const session = { api: {}, invoke: async () => undefined } as unknown as Session;
  const html = renderToStaticMarkup(createElement(EditorReloadSetting, { session, useTHook: () => key => key }));
  assert.match(html, /Reload editors to match the theme/);
  assert.match(html, /clears the editor’s undo history/);
  assert.doesNotMatch(html, /checked=""/);
});
