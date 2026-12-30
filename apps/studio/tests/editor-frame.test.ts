import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import type { CraftEditorPage, RouteTable } from '@sanaa/contracts';
import { pdfcraftPage } from '../../../features/pdfcraft/manifest.js';
import { photocraftPage } from '../../../features/photocraft/manifest.js';
import { chatColumn, EditorFrames, editorVariables, useEditorPanel } from '../src/editor-frame/index.js';
import { useEditorFiles } from '../src/editor-frame/files.js';
import { fitZoom, frameCut } from '../src/editor-frame/layout.js';
import { publishLibrary } from '../src/editor-frame/library.js';
import { publishPlace } from '../src/editor-frame/place.js';
import type { LibraryMenu } from '../src/shell/menus.js';
import { createApi } from '../src/shared/api.js';
import type { Session } from '../src/shared/hooks.js';
import { dictionaries } from '../src/i18n.js';
import { runHook } from './run-hook.js';

const site: CraftEditorPage = { moduleId: 'demo', version: '1.0.0', entry: 'index.html', aliases: [], panel: { width: 250, top: 40 } };
// Only what a first render reads: no effect runs, so nothing is requested or invoked.
const session = { api: createApi(fetch), invoke: async () => undefined, refresh: () => undefined } as unknown as Session;
const route = { path: '/demo', kind: 'workspace' as const, label: 'Demo', editor: site };
const render = (path: string, current: CraftEditorPage | undefined, chat = false) => {
  const table: Pick<RouteTable, 'match'> = { match: asked => asked === route.path ? { route: { ...route, editor: current ?? site }, path: asked, params: {} } : undefined };
  return renderToStaticMarkup(createElement(I18nProvider, {
    dictionaries, initialLocale: 'en',
    children: createElement(EditorFrames, { path, table, panel: { site: current }, session, documents: {}, chat, side: chat ? 'ai' : 'controls' }),
  }));
};

test('the shell reads the active editor\'s Library menu and where its chat starts', () => {
  const panel = runHook(() => useEditorPanel(site));
  assert.equal(panel.current.library, undefined);
  assert.deepEqual(panel.current.column, { top: 72 });
  const menu: LibraryMenu = { busy: false, files: [{ id: 'a', name: 'Dune.png', createdAt: 1 }], open: () => undefined, save: () => undefined };
  const stop = publishLibrary('demo', menu);
  panel.rerender();
  assert.equal(panel.current.library, menu);
  stop();
  panel.rerender();
  assert.equal(panel.current.library, undefined);
  panel.unmount();
  const elsewhere = runHook(() => useEditorPanel(undefined));
  assert.equal(elsewhere.current.column, undefined);
  elsewhere.unmount();
});

test('an editor page has no bar or tabs of its own, and no frame until its files are confirmed', () => {
  const html = render('/demo', site);
  assert.match(html, /data-active="true"/);
  assert.doesNotMatch(html, />Controls</);
  assert.doesNotMatch(html, />AI</);
  assert.doesNotMatch(html, /studio-editor-bar/);
  assert.match(html, /Checking the editor…/);
  assert.doesNotMatch(html, /<iframe/);
});

test('a page without an editor renders nothing until an editor has been opened', () => {
  assert.equal(render('/library', undefined), '');
});

test('the chat covers an editor\'s own column exactly, or sits beside an editor without one', () => {
  assert.equal(frameCut(photocraftPage, 'over'), 70);
  assert.equal(frameCut(photocraftPage, 'beside'), 360);
  assert.equal(frameCut(pdfcraftPage, 'beside'), 360);
  assert.match(render('/demo', site, true), /--studio-editor-cut:110px/);
  assert.match(render('/demo', site, false), /--studio-editor-cut:0px;--studio-editor-chat:0px/);
  assert.match(render('/demo', { ...site, panel: { ...site.panel, place: 'beside' } }, true), /--studio-editor-cut:360px/);
});

test('in light an editor\'s own bars are darkened where its manifest names them, else only its menu row', () => {
  assert.match(render('/demo', site), /--studio-editor-shade:0px 0 0/);
  const bars = { top: 90, left: 40, right: 300, bottom: 20 };
  assert.match(render('/demo', { ...site, light: { surface: '#d6d6d6', field: '#e2e2e2', bars } }),
    /--studio-editor-shade:90px calc\(var\(--studio-editor-cut\) \+ 300px\) 20px 40px/);
});

test('an editor starts at the top under its own menu row, or below Studio\'s, in its own colours', () => {
  assert.deepEqual(chatColumn(photocraftPage), { top: 68 });
  assert.deepEqual(chatColumn(pdfcraftPage), { top: 32 });
  assert.deepEqual(chatColumn({ ...pdfcraftPage, panel: { ...pdfcraftPage.panel, top: 0, bottom: 50 } }), { top: 32, bottom: 40 });
  assert.match(render('/demo', photocraftPage), /--studio-editor-top:0px/);
  const pdf = render('/demo', pdfcraftPage);
  assert.match(pdf, /--studio-editor-top:32px/);
  assert.match(pdf, /--studio-editor-zoom:0.8/);
  assert.match(pdf, /--studio-editor-surface:#262628/);
  assert.match(render('/demo', site), /--studio-editor-zoom:1;--studio-editor-surface:#282828/);
});

test('a frame that reports the chat beside it moves the column up under the top row, for that editor only', () => {
  assert.deepEqual(chatColumn(photocraftPage, 'beside'), { top: 32 });
  assert.deepEqual(chatColumn(photocraftPage, 'over'), { top: 68 });
  assert.deepEqual(chatColumn({ ...site, panel: { ...site.panel, bottom: 48 } }, 'beside'), { top: 32 });
  const panel = runHook(() => useEditorPanel(site));
  const elsewhere = publishPlace('another', 'beside');
  panel.rerender();
  assert.deepEqual(panel.current.column, { top: 72 });
  const stop = publishPlace('demo', 'beside');
  panel.rerender();
  assert.deepEqual(panel.current.column, { top: 32 });
  // The frame makes room by the same report the column is placed by.
  assert.match(render('/demo', site, true), /--studio-editor-cut:360px/);
  stop();
  elsewhere();
  panel.rerender();
  assert.deepEqual(panel.current.column, { top: 72 });
  panel.unmount();
});

test('the shell hands an editor\'s light colours to its style sheet', () => {
  assert.equal('--editor-light-surface' in editorVariables(site), false);
  const light = { surface: '#e6e6e6', field: '#fafafa' };
  const variables = editorVariables({ ...site, light });
  assert.equal(variables['--editor-light-surface'], '#e6e6e6');
  assert.equal(variables['--editor-light-field'], '#fafafa');
  assert.match(render('/demo', site), /data-dark="true"/);
  assert.doesNotMatch(render('/demo', { ...site, light }), /data-dark/);
});

test('the shell hands an editor\'s dim text colour to its style sheet only when the editor names one', () => {
  const colors = { surface: '#535353', field: '#454545' };
  assert.equal('--editor-dim' in editorVariables({ ...site, colors }), false);
  assert.equal('--editor-dim' in editorVariables({ ...site, colors: undefined }), false);
  assert.deepEqual(editorVariables({ ...site, colors: { ...colors, dim: '#c8c8c8' } }),
    { '--editor-surface': '#535353', '--editor-field': '#454545', '--editor-dim': '#c8c8c8' });
});

test('a page that needs a width is drawn smaller only when its frame is narrower than that', () => {
  const beside: CraftEditorPage = { ...site, panel: { width: 340, top: 0 }, zoom: .7, fit: { width: 1266, minZoom: .6 } };
  // 1440px and 1236px windows, without the 40px rail, then one too narrow for the lowest zoom.
  assert.equal(fitZoom(beside, 1400, 'beside'), .7);
  assert.equal(fitZoom(beside, 1196, 'beside'), .66);
  assert.equal(fitZoom(beside, 1000, 'beside'), .6);
  assert.equal(fitZoom(beside, 836, undefined), .66);
  // Over the editor's own column, the chat takes what that column leaves.
  assert.equal(fitZoom(beside, 1000, 'over'), .691);
  assert.equal(fitZoom({ ...beside, fit: undefined }, 400, 'beside'), .7);
});

test('editor installation uses the current session handler and module', async () => {
  const calls: unknown[] = [];
  let current = { ...session };
  let editor = site;
  const hook = runHook(() => useEditorFiles(editor, current));
  try {
    await hook.current.install();
    current = { ...current, invoke: async (tool, input) => { calls.push([tool, input]); } };
    hook.rerender();
    await hook.current.install();
    editor = { ...site, moduleId: 'other' };
    hook.rerender();
    await hook.current.install();
    assert.deepEqual(calls, [
      ['modules.engine.install', { id: site.moduleId }],
      ['modules.engine.install', { id: 'other' }],
    ]);
  } finally { hook.unmount(); await hook.settle(); }
});
