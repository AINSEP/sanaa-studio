import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { builtinRoutes, createRouteTable } from '@sanaa/contracts';
import { dictionaries } from '../src/i18n.js';
import { createApi } from '../src/shared/api.js';
import { InstalledList, type InstalledRow } from '../src/shared/installed-list.js';
import type { SectionSession } from '../src/shared/use-section.js';
import { AgentPluginsPage } from '../src/sections/agent-plugins/index.js';
import { ConnectorsPage } from '../src/sections/connectors/index.js';
import { PluginsPage } from '../src/sections/plugins/index.js';
import { SecretsPage } from '../src/sections/secrets/index.js';
import { SkillsPage } from '../src/sections/skills/index.js';
import { badgeText, bellCount } from '../src/shell/bell.js';
import { installedPages, isCurrentPlace, navPlaces } from '../src/shell/places.js';
import { photocraftPage } from '../../../features/photocraft/manifest.js';
import { PageControls } from '../src/shell/page-slots.js';
import { RightColumn } from '../src/shell/RightColumn.js';
import { Toast } from '../src/shell/Toast.js';

const render = (children: ReactNode) => renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children }));
const noop = () => undefined;

test('each section page says what it is for and does not claim to be empty before it has looked', () => {
  const sections: [ComponentType<{ session: SectionSession }>, string][] = [
    [PluginsPage, 'Plugins add features to Studio itself.'], [AgentPluginsPage, 'Agent plugins give the AI new tools and know-how.'],
    [SkillsPage, 'Skills are saved instructions.'], [ConnectorsPage, 'Connectors are outside services you sign in to.'],
    [SecretsPage, 'Secrets are your saved keys.'],
  ];
  const session: SectionSession = { api: createApi(async () => Response.json({ ok: true, value: [] })), stamp: 0,
    refresh: async () => undefined, setNotice: noop, setSuccess: noop };
  for (const [Page, sentence] of sections) {
    const html = render(createElement(Page, { session }));
    assert.ok(html.includes(sentence), sentence);
    assert.match(html, /Loading page/);
    assert.doesNotMatch(html, /Nothing here yet/);
  }
});

test('the added items list offers only what each item allows', () => {
  const list = (rows: readonly InstalledRow[]) => render(createElement(InstalledList,
    { label: 'Skills', rows, loaded: true, busy: false, retry: noop, empty: createElement('p', null, 'none added') }));
  assert.match(list([]), /none added/);
  const fixed = list([{ id: 'a', name: 'studio-docs', facts: ['Comes with an agent plugin.'] }]);
  assert.match(fixed, /studio-docs/);
  assert.doesNotMatch(fixed, /<button|type="checkbox"|none added/);
  const changeable = list([{ id: 'b', name: 'review', toggle: { on: true, change: noop }, remove: noop }]);
  assert.match(changeable, /aria-label="Use review"/);
  assert.match(changeable, /aria-label="Remove review"/);
});

test('nothing people read calls a section Integrations', async () => {
  const dictionary = await readFile(new URL('../src/en.json', import.meta.url), 'utf8');
  assert.doesNotMatch(dictionary, /Integrations/);
  for (const route of builtinRoutes) assert.notEqual(route.label as string, 'Integrations');
});

test('module pages sit behind the one Modules entry and light it', () => {
  const sidebar = [
    { path: '/library', label: 'Media', icon: 'a', group: 'workspace', order: 1 },
    { path: '/modules', label: 'Modules', icon: 'a', group: 'modules', order: 0 },
    { path: '/modules/a/b', label: 'Adjust', icon: 'a', group: 'modules', order: 1 },
  ] as const;
  assert.deepEqual(navPlaces(sidebar).map(entry => entry.path), ['/library', '/modules']);
  assert.deepEqual(installedPages({ sidebar, get: () => undefined }, '/modules/a/b'), [{ path: '/modules/a/b', label: 'Adjust', current: true }]);
  assert.equal(isCurrentPlace('/modules', '/modules/a/b'), true);
  assert.equal(isCurrentPlace('/library', '/modules/a/b'), false);
});

test('the module switchers list each module once, as its editor page or its only page', () => {
  // The tool page is ordered first, so the editor wins by its route data and not by its place.
  const table = createRouteTable([
    { path: '/modules/figcraft/documents', kind: 'workspace', label: 'Design tools', viewKey: 'figcraft.documents', sidebar: { group: 'modules', order: 20, icon: 'a' } },
    { path: '/modules/figcraft/editor', kind: 'workspace', label: 'FigCraft', editor: photocraftPage, sidebar: { group: 'modules', order: 21, icon: 'a' } },
    { path: '/modules/anicraft/overview', kind: 'workspace', label: 'AniCraft', viewKey: 'anicraft.overview', sidebar: { group: 'modules', order: 30, icon: 'a' } },
  ]);
  assert.deepEqual(installedPages(table, '/modules/figcraft/documents'), [
    { path: '/modules/figcraft/editor', label: 'FigCraft', current: true },
    { path: '/modules/anicraft/overview', label: 'AniCraft', current: false },
  ]);
});

test('the bell counts waiting requests and what the assistant did since Activity was last open', () => {
  const activity = [{ caller: 'agent', occurred: 20 }, { caller: 'agent', occurred: 5 }, { caller: 'owner', occurred: 30 }] as const;
  assert.equal(bellCount({ approvals: [1], activity, seen: 10 }), 2);
  assert.equal(bellCount({ seen: 0 }), 0);
  assert.equal(badgeText(9), '9');
  assert.equal(badgeText(10), '9+');
});

test('the chat keeps its place in the column whichever side is showing', () => {
  const chat = createElement('div', { id: 'chat' });
  for (const side of ['ai', 'controls'] as const) {
    const html = render(createElement(RightColumn, { side, chat, close: noop }));
    assert.match(html, /^<div class="studio-column"><div id="chat"><\/div><div class="studio-controls"/);
  }
});

test('page controls are drawn inline without a shell', () => {
  const html = render(createElement(PageControls, { label: 'Layers', children: 'rows' }));
  assert.equal(html, '<aside class="page-controls" aria-label="Layers">rows</aside>');
});

test('a failure floats until dismissed and a success leaves by itself', () => {
  const failure = render(createElement(Toast, { session: { notice: 'It broke', succeeded: false, setNotice: noop } }));
  assert.match(failure, /role="alert".*It broke.*aria-label="Dismiss"/);
  const success = render(createElement(Toast, { session: { notice: 'Saved', succeeded: true, setNotice: noop } }));
  assert.match(success, /role="status"/);
  assert.doesNotMatch(success, /<button/);
  assert.equal(render(createElement(Toast, { session: { notice: '', succeeded: false, setNotice: noop } })), '');
});
