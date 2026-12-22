import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { checkThemePackage, effectiveTokens, requiredTokens, resolveToken } from '@jini-ai/theming';
import { dockMax, dockMin, dockWantsEscape, dockWidth } from '../src/shell/dock-state.js';
import { themeIds } from '../src/themes/preference.js';
import { builtinRoutes, createRouteTable, type ModuleListing } from '@sanaa/contracts';
import { resolveRoute } from '../src/shell/navigation.js';
import { createApi } from '../src/shared/api.js';
import { dictionaries } from '../src/i18n.js';
import { refreshModuleCatalog, type ModuleCatalog } from '../src/modules/catalog.js';
import { createModuleMenuFocus } from '../src/modules/menu-focus.js';
import { createModuleHashFocus } from '../src/modules/hash-focus.js';
import { ModulesPage, useModules } from '../src/pages/ModulesPage.js';
import { ModulesMenu, ModulesMenuPanel, menuKey, showModule } from '../src/shell/ModulesMenu.js';

const table = createRouteTable(builtinRoutes);
const resolve = (path: string, ready = true) => resolveRoute({ table, path, ready });
const page = (path: string) => { const result = resolve(path); return result.state === 'matched' ? result.match.route : undefined; };

test('the shell recognizes Chat and utility routes without adding workspace tools', () => {
  for (const path of ['/chat', '/activity', '/settings', '/appearance', '/memory']) {
    assert.equal(page(path)?.path, path);
    assert.equal(page(path)?.kind, 'shell', path + ' is never agent-navigable.');
  }
  const canvas = resolve('/canvas/example');
  assert.ok(canvas.state === 'matched');
  assert.equal(canvas.match.route.path, '/canvas');
  assert.deepEqual(canvas.match.params, { slug: 'example' });
  assert.deepEqual(resolve('/something-else'), { state: 'fallback' });
});

test('deep links wait for the first registry snapshot before falling back to the Library', () => {
  assert.deepEqual(resolve('/modules/photo-tools/adjust', false), { state: 'pending' }, 'A module link is not resolved against built-ins alone.');
  assert.deepEqual(resolve('/something-else', false), { state: 'pending' });
  assert.deepEqual(resolve('/modules/photo-tools/adjust'), { state: 'fallback' }, 'An unregistered module link falls back without loading module code.');
  assert.deepEqual(resolve('/', false), { state: 'fallback' }, 'The root is never a stale module link.');
  assert.equal(page('/library')?.kind, 'workspace');
  const withModule = createRouteTable([...builtinRoutes, { path: '/modules/photo-tools/adjust', kind: 'workspace', label: 'Adjust' }]);
  const result = resolveRoute({ table: withModule, path: '/modules/photo-tools/adjust', ready: true });
  assert.equal(result.state === 'matched' && result.match.route.path, '/modules/photo-tools/adjust');
});

test('every built-in route label has an English translation', async () => {
  const dictionary = JSON.parse(await readFile(new URL('../src/en.json', import.meta.url), 'utf8')) as Record<string, string>;
  for (const route of builtinRoutes) assert.equal(typeof dictionary[route.label], 'string', route.label);
});
test('dock resizing is bounded and Escape belongs to menus and dialogs first', () => {
  assert.equal(dockWidth(0, 1500), dockMin);
  assert.equal(dockWidth(900, 2000), dockMax);
  assert.equal(dockWidth(900, 800), 440);
  assert.equal(dockWidth(Number.NaN, 1500), 344);
  assert.equal(dockWantsEscape({ key: 'Escape', defaultPrevented: false, claimed: false }), true);
  assert.equal(dockWantsEscape({ key: 'Escape', defaultPrevented: false, claimed: true }), false);
  assert.equal(dockWantsEscape({ key: 'Escape', defaultPrevented: true, claimed: false }), false);
  assert.equal(dockWantsEscape({ key: 'Enter', defaultPrevented: false, claimed: false }), false);
});
for (const id of themeIds) test(id + ' passes the published Jini theme validator for both schemes', async () => {
  const css = await readFile(new URL('../src/themes/' + id + '/theme.css', import.meta.url), 'utf8');
  const manifest = JSON.parse(await readFile(new URL('../src/themes/' + id + '/manifest.json', import.meta.url), 'utf8'));
  const result = checkThemePackage({ manifest, css, files: {} }, { allowedFontImports: [] });
  assert.ok(result.ok, result.ok ? undefined : result.error);
  const light = effectiveTokens([css], 'light');
  const dark = effectiveTokens([css], 'dark');
  for (const scheme of [light, dark]) {
    for (const token of requiredTokens) assert.ok(scheme.has(token), token);
    assert.notEqual(resolveToken(scheme, '--primary'), resolveToken(scheme, '--highlight'));
  }
  assert.notEqual(resolveToken(light, '--bg'), resolveToken(dark, '--bg'));
});

const session = { api: createApi(fetch), invoke: async () => undefined };
const noAction = () => undefined;
const render = (children: ReactNode) => renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children }));
const listing = (id: string, extra: Partial<ModuleListing> = {}): ModuleListing => ({
  id, label: 'Fixture module', description: 'A fixture.', version: '1.0.0', installed: false, ...extra,
});
const catalogModel = (catalog: ModuleCatalog): ReturnType<typeof useModules> => ({
  ...catalog, items: catalog.items, retry: async () => undefined, busy: undefined, add: async () => undefined, remove: async () => undefined, install: async () => undefined, cancel: async () => undefined,
});
const fakeModules = (items?: ModuleListing[]): typeof useModules => () => catalogModel({ items, status: items ? 'ready' : 'loading' });
const panel = (items?: ModuleListing[]) => render(createElement(ModulesMenuPanel, { session, changed: noAction, visit: noAction, useModulesHook: fakeModules(items) }));

test('the Modules rail icon is a menu button that starts closed', () => {
  const html = render(createElement(ModulesMenu, { session, changed: noAction, go: noAction, current: true, useModulesHook: fakeModules([]) }));
  assert.match(html, /data-agent-element="nav-modules"/);
  assert.match(html, /aria-haspopup="menu"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-current="page"/);
  assert.doesNotMatch(html, /role="menu"/);
});

test('the Modules popover lists every catalog module with its state, download size and focused page link', () => {
  const html = panel([
    listing('photo-tools', { installed: true, engine: { state: 'ready', version: '1.0.0', sizeBytes: 48_000_000 } }),
    listing('vector-tools', { engine: { state: 'missing', version: '1.0.0', sizeBytes: 12_345_678 } }),
    listing('pdf-tools'),
  ]);
  for (const id of ['photo-tools', 'vector-tools', 'pdf-tools']) assert.match(html, new RegExp('href="/modules#' + id + '"'));
  assert.match(html, /data-state="added"/);
  assert.match(html, /data-state="engine-missing"/);
  assert.match(html, /data-state="not-added"/);
  assert.match(html, />Added</);
  assert.match(html, />Engine missing</);
  assert.match(html, />Not added</);
  assert.match(html, />48 MB</);
  assert.match(html, />12 MB</);
  assert.match(html, /href="\/modules" class="studio-modules-manage"[^>]*>Manage modules</);
});

test('the Modules popover still renders with zero modules and while the catalog loads', () => {
  const empty = panel([]);
  assert.match(empty, /No modules are available/);
  assert.doesNotMatch(empty, /studio-modules-entry/);
  assert.match(empty, /studio-modules-manage/);
  assert.match(panel(), /Loading modules…/);
});

test('menu keys wrap focus, jump to the ends and close on Escape or Tab', () => {
  assert.equal(menuKey('ArrowDown', -1, 3), 0);
  assert.equal(menuKey('ArrowDown', 2, 3), 0);
  assert.equal(menuKey('ArrowUp', -1, 3), 2);
  assert.equal(menuKey('ArrowUp', 0, 3), 2);
  assert.equal(menuKey('Home', 2, 3), 0);
  assert.equal(menuKey('End', 0, 3), 2);
  assert.equal(menuKey('Escape', 1, 3), 'close');
  assert.equal(menuKey('Tab', 1, 3), 'close');
  assert.equal(menuKey('Enter', 1, 3), undefined);
  assert.equal(menuKey('ArrowDown', -1, 0), undefined);
});

test('catalog outages show a coded retry in both views and keep the last modules until retry succeeds', async () => {
  const saved = listing('photo-tools');
  const results = [new Response('offline', { status: 503 }), Response.json([saved]),
    new Response('offline', { status: 503 }), Response.json([])];
  const api = createApi(async path => {
    assert.equal(path, '/api/modules');
    const next = results.shift();
    assert.ok(next);
    return next;
  });
  let catalog: ModuleCatalog = { status: 'loading' };
  const retry = async () => {
    await refreshModuleCatalog(api, update => { catalog = typeof update === 'function' ? update(catalog) : update; }, new AbortController().signal);
  };
  const views = () => {
    const props = { session, changed: noAction, useModulesHook: () => ({ ...catalogModel(catalog), retry }) };
    return [render(createElement(ModulesPage, props)), render(createElement(ModulesMenuPanel, { ...props, visit: noAction }))];
  };
  const first = retry();
  for (const html of views()) assert.match(html, /Loading modules…/);
  await first;
  for (const html of views()) assertCatalogError(html);
  await retry();
  assert.deepEqual(catalog, { items: [saved], status: 'ready' });
  await retry();
  for (const html of views()) {
    assertCatalogError(html);
    assert.match(html, /Fixture module/);
  }
  await retry();
  for (const html of views()) {
    assert.match(html, /No modules are available/);
    assert.doesNotMatch(html, /MODULE_CATALOG_LOAD_FAILED|Loading modules…|Fixture module/);
  }
});

function assertCatalogError(html: string) {
  assert.match(html, /role="alert"[^>]*>Studio could not load the module catalog\. Try again\. \(MODULE_CATALOG_LOAD_FAILED\)/);
  assert.match(html, />Retry<\/button>/);
  assert.doesNotMatch(html, /No modules are available|Loading modules…/);
}

test('a module link waits for its row and download progress leaves focus on Cancel', () => {
  let active = 'outside';
  const element = (id: string) => ({ focus: () => { active = id; } });
  const rows = new Map<string, ReturnType<typeof element>>();
  const focusRow = createModuleHashFocus(id => rows.get(id) ?? null);
  focusRow('#photo-tools');
  assert.equal(active, 'outside');

  rows.set('photo-tools', element('photo-tools'));
  focusRow('#photo-tools');
  assert.equal(active, 'photo-tools');
  element('cancel').focus();
  focusRow('#photo-tools');
  focusRow('#photo-tools');
  assert.equal(active, 'cancel');

  rows.set('vector-tools', element('vector-tools'));
  focusRow('#vector-tools');
  assert.equal(active, 'vector-tools');
  focusRow('#photo-tools');
  assert.equal(active, 'photo-tools');
});

test('delayed ArrowDown and ArrowUp focus opposite module rows and honor intervening focus', () => {
  const origin = null;
  let focused = 'trigger';
  const element = (id: string) => ({ focus: () => { focused = id; } });
  const manage = element('manage');
  let rows: ReturnType<typeof element>[] = [];
  const entries = (modulesOnly: boolean) => modulesOnly ? rows : [...rows, manage];

  for (const [last, expected] of [[false, 'photo-tools'], [true, 'vector-tools']] as const) {
    rows = [];
    focused = 'trigger';
    const request = createModuleMenuFocus({ last, origin, entries });
    request.settle('loading', origin);
    assert.equal(focused, 'trigger');
    rows = [element('photo-tools'), element('vector-tools')];
    request.settle('ready', origin);
    assert.equal(focused, expected);
    manage.focus();
    request.settle('ready', origin);
    assert.equal(focused, 'manage');
  }

  const changedFocus = createModuleMenuFocus({ last: false, origin, entries });
  changedFocus.settle('loading', origin);
  changedFocus.cancel();
  manage.focus();
  changedFocus.settle('ready', origin);
  assert.equal(focused, 'manage');

  rows = [];
  focused = 'trigger';
  const empty = createModuleMenuFocus({ last: false, origin, entries });
  empty.settle('ready', origin);
  assert.equal(focused, 'manage');
});

test('opening a module from the menu keeps the history entry, so Back still works', context => {
  const calls: unknown[] = [];
  const state = { sanaaPosition: 3 };
  const stubs = {
    history: { state, replaceState: (...args: unknown[]) => calls.push(args) },
    window: { dispatchEvent: (event: Event) => calls.push(event.type) },
  };
  for (const [name, value] of Object.entries(stubs)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    context.after(() => before ? Object.defineProperty(globalThis, name, before) : Reflect.deleteProperty(globalThis, name));
  }
  showModule('photocraft');
  assert.deepEqual(calls, [[state, '', '#photocraft'], 'hashchange']);
});
