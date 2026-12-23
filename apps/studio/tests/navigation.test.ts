import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { builtinRoutes, createRouteTable } from '@sanaa/contracts';
import { addressTab, historyEnd, openAddress, tabAddress, useAddressTab } from '../src/shell/address.js';
import { agentRoute, isShowing, redirectAddress, useNavigation } from '../src/shell/navigation.js';
import { pageTitle } from '../src/shell/page-title.js';
import { createApi } from '../src/shared/api.js';
import { runHook } from './run-hook.js';

const table = createRouteTable(builtinRoutes);
/** Run last first: a hook must unmount, stopping its timers, while the stubbed browser is still there. */
const cleanups: (() => unknown)[] = [];
afterEach(async () => { for (const clean of cleanups.splice(0).reverse()) await clean(); });

/** A browser with real history entries, so Back and Forward move through what Studio pushed. */
function fakeBrowser(address: string) {
  const entries = [{ state: null as unknown, address }];
  let at = 0;
  // React looks for this class on whatever `window` is.
  const target = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  const url = () => new URL(entries[at]!.address, 'http://studio');
  const go = (by: number) => { at += by; target.dispatchEvent(new Event('popstate')); };
  const store = new Map<string, string>([['sanaa.navigation.end', '0']]);
  const stubs = {
    location: { get pathname() { return url().pathname; }, get search() { return url().search; }, get hash() { return url().hash; } },
    history: {
      get state() { return entries[at]!.state; },
      pushState(state: unknown, _: string, next: string) { entries.splice(++at, Infinity, { state, address: next }); },
      replaceState(state: unknown, _: string, next?: string) { entries[at] = { state, address: next ?? entries[at]!.address }; },
      back: () => go(-1), forward: () => go(1),
    },
    window: target,
    document: { hidden: true },
    sessionStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
  };
  for (const [name, value] of Object.entries(stubs)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    cleanups.push(() => before ? Object.defineProperty(globalThis, name, before) : Reflect.deleteProperty(globalThis, name));
  }
  return { address: () => entries[at]!.address, count: () => entries.length, show: () => { stubs.document.hidden = false; } };
}

/** A mounted hook, unmounted before the stubbed browser goes away so its timers stop. */
async function mounted<Value>(useHook: () => Value) {
  const hook = runHook(useHook);
  const settle = async () => { await hook.settle(); hook.rerender(); };
  await settle();
  cleanups.push(async () => { hook.unmount(); await hook.settle(); });
  return { get current() { return hook.current; }, after: async (act: () => void) => { act(); await settle(); } };
}
const offline = () => createApi(async () => new Response('offline', { status: 503 }));

/** A server's navigation and registry answers. `hold` keeps the next navigation answer back until it is released. */
function fakeServer(state: { route: string; version: number; revision: number }) {
  let held: Promise<Response> | undefined;
  const api = createApi(async path => {
    if (path !== '/api/navigation') {
      return Response.json({ revision: state.revision, routes: table.routes, sidebar: table.sidebar, installed: [], slots: [] });
    }
    const late = held;
    held = undefined;
    return late ?? Response.json({ route: state.route, version: state.version, registryRevision: state.revision });
  });
  return {
    api, state,
    hold() {
      let release!: (answer: Response) => void;
      held = new Promise(resolve => { release = resolve; });
      return release;
    },
  };
}

test('every old address leads to its new home, keeping its query', () => {
  const to = (address: string) => redirectAddress(table, address).address;
  assert.equal(to('/fonts'), '/brand?tab=fonts');
  assert.equal(to('/fonts?view=installed'), '/brand?tab=fonts&view=installed');
  assert.equal(to('/appearance'), '/settings?tab=appearance');
  assert.equal(to('/activity?view=agent'), '/settings?tab=activity&view=agent');
  assert.equal(to('/memory'), '/settings?tab=memory');
  assert.deepEqual(redirectAddress(table, '/chat'), { address: '/library', chat: true });
  for (const { path } of builtinRoutes) assert.equal(table.match(new URL(to(path), 'http://studio').pathname)?.route.tabOf, undefined, path);
  for (const address of ['/library?tab=trash', '/modules#photocraft', '/canvas/poster']) assert.deepEqual(redirectAddress(table, address), { address, chat: false });
});

test('a tab is read from the address and written back, dropping defaults and inner views', () => {
  const read = (address: string) => addressTab({ address, route: '/library', ids: ['all', 'images'], initial: 'all' });
  assert.equal(read('/library'), 'all');
  assert.equal(read('/library?tab=images'), 'images');
  assert.equal(read('/library?tab=nonsense'), 'all');
  assert.equal(read('/settings?tab=images'), undefined, 'Another page says nothing about this one.');
  assert.equal(tabAddress({ address: '/library?q=a', id: 'images', initial: 'all' }), '/library?q=a&tab=images');
  assert.equal(tabAddress({ address: '/library?tab=images', id: 'all', initial: 'all' }), '/library');
  assert.equal(tabAddress({ address: '/brand?tab=fonts&view=installed', id: 'kit', initial: 'kit' }), '/brand');
  assert.equal(tabAddress({ address: '/brand?tab=fonts', key: 'view', id: 'installed', initial: 'discover' }), '/brand?tab=fonts&view=installed');
});

test('a page keeps its tab through a reload and while another page is showing', async () => {
  const browser = fakeBrowser('/library?tab=images');
  const hook = await mounted(() => useAddressTab({ route: '/library', ids: ['all', 'images', 'trash'], initial: 'all' }));
  assert.equal(hook.current[0], 'images');
  await hook.after(() => openAddress('/settings?tab=privacy'));
  assert.equal(hook.current[0], 'images');
  await hook.after(() => hook.current[1]('trash'));
  assert.equal(hook.current[0], 'trash');
  assert.equal(browser.address(), '/settings?tab=privacy', 'A hidden page never moves the window.');
  await hook.after(() => openAddress('/library'));
  assert.equal(hook.current[0], 'all');
  await hook.after(() => hook.current[1]('trash'));
  assert.equal(browser.address(), '/library?tab=trash');
});

test('navigation remembers the workspace address and history positions survive Back, Forward and a module hash', async () => {
  const browser = fakeBrowser('/library?tab=images');
  const api = offline();
  const hook = await mounted(() => useNavigation(api));
  const nav = () => hook.current;
  assert.deepEqual([nav().page, nav().tab, nav().canBack, nav().canForward], ['/library', 'images', false, false]);
  await hook.after(() => nav().open('/appearance'));
  assert.deepEqual([browser.address(), nav().page, nav().tab], ['/settings?tab=appearance', '/settings', 'appearance']);
  assert.equal(nav().workspaceAddress, '/library?tab=images');
  assert.equal(nav().hrefFor('/library'), '/library?tab=images');
  assert.equal(nav().hrefFor('/brand'), '/brand');
  await hook.after(() => nav().open('/modules#photocraft'));
  assert.deepEqual([nav().page, historyEnd()], ['/modules', 2]);
  await hook.after(() => nav().back());
  await hook.after(() => nav().back());
  assert.deepEqual([browser.address(), nav().canBack, nav().canForward], ['/library?tab=images', false, true]);
  await hook.after(() => nav().forward());
  await hook.after(() => nav().forward());
  assert.deepEqual([browser.address(), nav().canBack, nav().canForward], ['/modules#photocraft', true, false]);
});

test('opening Chat leaves a single Library entry and asks for the composer', async () => {
  const browser = fakeBrowser('/chat');
  const api = offline();
  const hook = await mounted(() => useNavigation(api));
  assert.deepEqual([browser.address(), browser.count(), hook.current.page, hook.current.chatRequests], ['/library', 1, '/library', 1]);
});

test('the assistant moves the window only when the page it names is not already showing', () => {
  const showing = (target: string, current: string) => isShowing(table, redirectAddress(table, target).address, current);
  assert.equal(showing('/fonts', '/brand?tab=fonts'), true, 'No loop after the redirect.');
  assert.equal(showing('/fonts', '/brand'), false);
  assert.equal(showing('/brand', '/brand?tab=fonts'), false, 'Fonts was its own page, so Brand leaves it.');
  assert.equal(showing('/library', '/library?tab=images'), true);
  assert.equal(showing('/canvas', '/canvas/poster'), true);
  assert.equal(showing('/video', '/library'), false);
});

test('the route reported to the server agrees with the window, so the poll cannot bounce it', () => {
  assert.equal(agentRoute(table, '/fonts'), '/fonts');
  assert.equal(agentRoute(table, '/brand?tab=fonts'), '/fonts');
  assert.equal(agentRoute(table, '/library?tab=images'), '/library');
  assert.equal(agentRoute(table, '/chat'), '/library');
  for (const address of ['/settings', '/canvas/poster']) assert.equal(agentRoute(table, address), undefined, address);
});

test('the document title names the open tab when the address does', () => {
  assert.equal(pageTitle({ table, page: '/brand', t: key => key, tab: 'Fonts' }), 'Fonts · Sanaa Studio');
});

test('each Settings tab has an address that survives a reload, Back and Forward', async () => {
  const browser = fakeBrowser('/settings');
  const api = offline();
  const hook = await mounted(() => useNavigation(api));
  const tabs = ['access', 'privacy', 'storage', 'appearance', 'activity', 'memory'];
  assert.deepEqual([hook.current.page, hook.current.tab], ['/settings', undefined]);
  for (const id of tabs) {
    await hook.after(() => openAddress(tabAddress({ address: browser.address(), id, initial: 'runtimes' })));
    assert.deepEqual([browser.address(), hook.current.tab], ['/settings?tab=' + id, id]);
  }
  await hook.after(() => hook.current.back());
  assert.equal(hook.current.tab, 'activity');
  await hook.after(() => hook.current.forward());
  assert.equal(hook.current.tab, 'memory');
  const reloaded = await mounted(() => useNavigation(api));
  assert.deepEqual([reloaded.current.page, reloaded.current.tab], ['/settings', 'memory']);
  await hook.after(() => openAddress(tabAddress({ address: browser.address(), id: 'runtimes', initial: 'runtimes' })));
  assert.equal(browser.address(), '/settings');
});

test('a restarted server, counting from the start again, leaves the window where it is and is followed from there', async context => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  const browser = fakeBrowser('/library');
  browser.show();
  const server = fakeServer({ route: '/library', version: 5, revision: 9 });
  const hook = await mounted(() => useNavigation(server.api));
  const poll = () => hook.after(() => context.mock.timers.tick(1500));
  await hook.after(() => hook.current.open('/canvas'));
  assert.equal(hook.current.registryRevision, 9);
  Object.assign(server.state, { route: '/library', version: 0, revision: 2 });
  await poll();
  assert.deepEqual([browser.address(), hook.current.registryRevision], ['/canvas', 2]);
  Object.assign(server.state, { route: '/video', version: 1 });
  await poll();
  assert.equal(browser.address(), '/video');
});

test('a late poll that crosses the owner\'s own navigation moves nothing', async context => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  const browser = fakeBrowser('/library');
  browser.show();
  const server = fakeServer({ route: '/video', version: 3, revision: 1 });
  const hook = await mounted(() => useNavigation(server.api));
  const poll = () => hook.after(() => context.mock.timers.tick(1500));
  const release = server.hold();
  await poll();
  await hook.after(() => {
    hook.current.open('/canvas');
    hook.current.localNavigation({ route: '/canvas', version: 4 });
  });
  await hook.after(() => release(Response.json({ route: '/video', version: 3, registryRevision: 1 })));
  assert.equal(browser.address(), '/canvas');
  // The owner's own version still counts, so hearing it again does not pull them back.
  await hook.after(() => hook.current.open('/brand'));
  Object.assign(server.state, { route: '/canvas', version: 4 });
  await poll();
  assert.equal(browser.address(), '/brand');
});
