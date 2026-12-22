import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import type { CraftEditorPage, RouteTable } from '@sanaa/contracts';
import { EditorFrames, useEditorPanel, type EditorPanel } from '../src/editor-frame/index.js';
import { createApi } from '../src/shared/api.js';
import type { Session } from '../src/shared/hooks.js';
import { dictionaries } from '../src/i18n.js';
import { runHook } from './run-hook.js';

const site: CraftEditorPage = { moduleId: 'demo', version: '1.0.0', entry: 'index.html', aliases: [], panel: { width: 250, top: 40 } };
// Only what a first render reads: no effect runs, so nothing is requested or invoked.
const session = { api: createApi(fetch), invoke: async () => undefined, refresh: () => undefined } as unknown as Session;
const route = { path: '/demo', kind: 'workspace' as const, label: 'Demo', editor: site };
const table: Pick<RouteTable, 'match'> = { match: path => path === route.path ? { route, path, params: {} } : undefined };
const panel = (current: CraftEditorPage | undefined): EditorPanel =>
  ({ site: current, tab: 'controls', setTab: () => undefined, assistant: false, column: undefined });
const render = (path: string, current: CraftEditorPage | undefined) => renderToStaticMarkup(createElement(I18nProvider, {
  dictionaries, initialLocale: 'en', children: createElement(EditorFrames, { path, table, panel: panel(current), session, documents: {} }),
}));

test('the AI tab gives the chat the editor column only on an editor page', () => {
  const editor = runHook(() => useEditorPanel(site));
  assert.equal(editor.current.assistant, false);
  assert.equal(editor.current.column, undefined);
  editor.current.setTab('ai');
  editor.rerender();
  assert.equal(editor.current.assistant, true);
  assert.deepEqual(editor.current.column, site.panel);
  editor.unmount();
  const elsewhere = runHook(() => useEditorPanel(undefined));
  elsewhere.current.setTab('ai');
  elsewhere.rerender();
  assert.equal(elsewhere.current.assistant, false);
  elsewhere.unmount();
});

test('an editor page shows the Controls and AI tabs, and no frame until its files are confirmed', () => {
  const html = render('/demo', site);
  assert.match(html, /data-active="true"/);
  assert.match(html, /--studio-editor-panel:250px/);
  assert.match(html, />Controls</);
  assert.match(html, />AI</);
  assert.match(html, /Checking the editor…/);
  assert.doesNotMatch(html, /<iframe/);
});

test('a page without an editor renders nothing until an editor has been opened', () => {
  assert.equal(render('/library', undefined), '');
});

test('a chat placed beside the editor narrows the frame only while the AI tab shows', () => {
  const beside: CraftEditorPage = { ...site, panel: { width: 250, top: 0, place: 'beside' } };
  const table: Pick<RouteTable, 'match'> = { match: path => ({ route: { ...route, editor: beside }, path, params: {} }) };
  const narrowed = (assistant: boolean) => renderToStaticMarkup(createElement(I18nProvider, {
    dictionaries, initialLocale: 'en',
    children: createElement(EditorFrames, { path: '/demo', table, panel: { ...panel(beside), assistant }, session, documents: {} }),
  }));
  assert.match(narrowed(true), /data-beside="true"/);
  assert.match(narrowed(false), /data-beside="false"/);
});
