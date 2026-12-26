import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import type { FontRecord } from '@sanaa/contracts';
import { dictionaries } from '../src/i18n.js';
import { FontsPage } from '../src/pages/FontsPage.js';
import { useFonts } from '../src/pages/fonts-model.js';
import type { Session } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

const t = () => (key: string) => key;
const installed = (name: string, key: string): FontRecord => ({ id: crypto.randomUUID(), name, faces: [name + '.ttf'], primary: name + '.ttf',
  source: { kind: 'catalog', key, license: 'OFL-1.1', licenseFile: 'OFL.txt' } });
const first = installed('Alpha', 'alpha');
const second = installed('Beta', 'beta');

function fontSession(overrides: Partial<Session['api']> = {}) {
  const notices: string[] = [];
  const api = { invoke: async (id: string, input: { after?: string }) => {
    if (id !== 'fonts.list') return { ok: true, value: undefined };
    return { ok: true, value: input.after ? { items: [second] } : { items: [first], next: first.id } };
  }, ...overrides };
  const session = { api, stamp: 0, invoke: async () => undefined, setNotice: (notice: string) => notices.push(notice) };
  return { session: session as unknown as Session, notices };
}

test('the model reads every page of installed fonts, not only the page on screen', async () => {
  const { session } = fontSession();
  const hook = runHook(() => useFonts(session, t));
  await hook.settle();
  assert.deepEqual(hook.current.all?.map(font => font.name), ['Alpha', 'Beta']);
  assert.deepEqual(hook.current.installed?.items.map(font => font.name), ['Alpha']);
  hook.unmount();
});

test('the tab count and the catalog include fonts installed on other pages', () => {
  const noop = async () => undefined;
  const model = { t: t(), installed: { items: [first], next: first.id }, all: [first, second], offset: 0, busy: false, failures: [],
    search: { status: 'online', items: [{ key: 'beta', name: 'Beta', license: 'OFL-1.1' }] }, find: noop, install: noop, browse: noop };
  const html = renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children:
    createElement(FontsPage, { session: {} as Session, useFontsHook: (() => model) as unknown as typeof useFonts }) }));
  assert.match(html, />2</);
  assert.match(html, /<button(?=[^>]*type="button")(?=[^>]*disabled="")(?=[^>]*data-agent-element="font-install-beta")[^>]*>Installed<\/button>/);
});

async function importFont(failure: Error) {
  const { session, notices } = fontSession({ stage: async () => { throw failure; } });
  const hook = runHook(() => useFonts(session, t));
  const data = new FormData();
  data.set('font', new File(['x'], 'type.ttf'));
  await hook.current.importLocal(data);
  hook.unmount();
  return notices;
}

test('a failed font upload shows why it failed, not the file rule', async () => {
  const refusal = Object.assign(new Error('The disk is full. Free space and try again.'), { code: 'io_error' });
  assert.deepEqual(await importFont(refusal), [refusal.message]);
  assert.deepEqual(await importFont(new TypeError('Failed to fetch')), ['Studio could not reach the local server.']);
});
