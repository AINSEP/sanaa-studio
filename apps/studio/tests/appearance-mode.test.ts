import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { dictionaries } from '../src/i18n.js';
import { AppearancePage } from '../src/pages/AppearancePage.js';
import { useAppearance } from '../src/themes/use-appearance.js';
import { runHook } from './run-hook.js';

const none = () => undefined;

function fakeBrowser(context: { after(fn: () => void): void }, stored: { scheme?: string }, dark: boolean) {
  const root = { dataset: {} as Record<string, string>, style: { setProperty: none, removeProperty: none }, toggleAttribute: none };
  const media = { matches: dark, change: none as () => void, addEventListener(_: string, run: () => void) { media.change = run; }, removeEventListener: none };
  Object.assign(globalThis, {
    document: { documentElement: root, getElementById: () => null },
    matchMedia: () => media,
    localStorage: { getItem: (key: string) => key === 'sanaa.appearance' ? JSON.stringify(stored) : null, setItem: none, removeItem: none },
  });
  context.after(() => { for (const key of ['document', 'matchMedia', 'localStorage']) Reflect.deleteProperty(globalThis, key); });
  return { root, media };
}

/** The label of the colour mode whose radio is checked. */
function chosen(appearance: ReturnType<typeof useAppearance>) {
  const html = renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en',
    children: createElement(AppearancePage, { appearance }) }));
  const checked = html.split('<label').filter(part => /name="color-mode" checked=""/.test(part));
  assert.equal(checked.length, 1);
  return /<span>(\w+)<\/span><\/label>/.exec(checked[0]!)?.[1];
}

test('the checked colour mode and the page scheme always agree', async context => {
  for (const dark of [false, true]) {
    for (const [scheme, label] of [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']] as const) {
      const { root } = fakeBrowser(context, { scheme }, dark);
      const hook = runHook(useAppearance);
      await hook.settle();
      assert.equal(root.dataset.colorScheme, scheme === 'system' ? (dark ? 'dark' : 'light') : scheme, scheme);
      assert.equal(hook.current.scheme, root.dataset.colorScheme);
      assert.equal(chosen(hook.current), label);
      hook.unmount();
    }
  }
});

test('System follows the computer while it stays checked, and a picked mode then holds', async context => {
  const { root, media } = fakeBrowser(context, { scheme: 'system' }, false);
  const hook = runHook(useAppearance);
  await hook.settle();
  media.matches = true;
  media.change();
  await hook.settle();
  assert.deepEqual([root.dataset.colorScheme, chosen(hook.current)], ['dark', 'System']);
  hook.current.change({ scheme: 'light' });
  await hook.settle();
  assert.deepEqual([root.dataset.colorScheme, chosen(hook.current)], ['light', 'Light']);
  hook.unmount();
});
