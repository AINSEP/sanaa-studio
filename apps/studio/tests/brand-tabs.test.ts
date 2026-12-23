import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { dictionaries } from '../src/i18n.js';
import { BrandPage } from '../src/pages/BrandPage.js';
import { FontsPage } from '../src/pages/FontsPage.js';
import type { useBrand } from '../src/pages/brand-model.js';
import type { useFonts } from '../src/pages/fonts-model.js';
import type { Session } from '../src/shared/hooks.js';
import { createSlotStore, PageSlotsProvider } from '../src/shell/page-slots.js';
import { runHook } from './run-hook.js';

const t = (key: string) => key;
const noop = async () => undefined;
const kit = { id: 'k', revision: 1, name: 'Test brand', logos: [], palette: [], fonts: [], voice: '' };
const render = (children: ReactNode) => renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children }));

function brandModel(current?: typeof kit) {
  const removed: string[] = [];
  const model = { t, current, kits: current ? [current] : [], images: [], fonts: [], failures: [], selection: current?.id ?? '', api: {},
    remove: async () => { removed.push('k'); } };
  const useBrandHook = (() => model) as unknown as typeof useBrand;
  return { removed, props: { session: {} as Session, useBrandHook } };
}
const fonts = { session: {} as Session, useFontsHook: (() => ({ t, failures: [], offset: 0, busy: false, find: noop, install: noop, browse: noop })) as unknown as typeof useFonts };

test('both pages are headed Brand, with Brand Kit and Fonts as its tabs', () => {
  for (const [html, label] of [[render(createElement(BrandPage, brandModel(kit).props)), 'Brand Kit'], [render(createElement(FontsPage, fonts)), 'Fonts']] as const) {
    assert.match(html, /<h1>Brand<\/h1>/);
    assert.match(html, new RegExp('aria-selected="true"[^>]*>(?:(?!</button>).)*>' + label + '</span></button>'));
    assert.match(html, /aria-label="Brand sections"/);
  }
  const brand = render(createElement(BrandPage, brandModel(kit).props));
  assert.match(brand, /<span class="brand-switcher-label">Choose a brand kit<\/span><select/);
  assert.match(brand, /Brand identity.*Logos and fonts.*name="voice".*name="logos"/s, 'both halves of the form stay mounted');
  assert.match(render(createElement(FontsPage, fonts)), /aria-selected="true"[^>]*>(?:(?!<\/button>).)*>Font catalog</);
});

/** The menus a page registers, as the menu row would read them. */
async function menus(context: TestContext, usePage: () => unknown) {
  const store = createSlotStore();
  const window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  Object.assign(globalThis, { window, location: { pathname: '/brand', search: '', hash: '' } });
  context.after(() => { Reflect.deleteProperty(globalThis, 'location'); });
  const hook = runHook(usePage, probe => createElement(PageSlotsProvider, { store, children: probe as ReactNode }));
  await hook.settle();
  context.after(() => hook.unmount());
  const registered = Object.values(store.get().menus);
  const items = (key: 'file' | 'edit') => registered.flatMap(entry => entry[key] ?? []);
  return { file: items('file'), edit: items('edit') };
}
const labels = (items: readonly { label: string; disabled?: boolean }[]) => items.map(item => [item.label, !!item.disabled]);

test('the Brand Kit puts New, Save and Delete in the menus, and Delete runs the same command as the button', async context => {
  const { props, removed } = brandModel(kit);
  const page = await menus(context, () => BrandPage(props));
  assert.deepEqual(labels(page.file), [['New brand…', false], ['Save brand kit', false]]);
  assert.deepEqual(labels(page.edit), [['Delete brand kit', false]]);
  page.edit[0]!.run();
  assert.deepEqual(removed, ['k']);
});

test('without a kit there is nothing to save or delete', async context => {
  const page = await menus(context, () => BrandPage(brandModel().props));
  assert.deepEqual(labels([...page.file, ...page.edit]), [['New brand…', false], ['Save brand kit', true], ['Delete brand kit', true]]);
});

test('Fonts offers Import font in File', async context => {
  const page = await menus(context, () => FontsPage(fonts));
  assert.deepEqual(labels(page.file), [['Import font…', false]]);
});
