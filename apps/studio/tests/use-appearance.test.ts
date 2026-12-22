import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { customKey, packLocalTheme, validateLocalTheme } from '../src/themes/custom-package.js';
import { useAppearance } from '../src/themes/use-appearance.js';
import { runHook } from './run-hook.js';

const blocked = () => { throw new Error('Storage is blocked'); };

async function storedTheme() {
  const css = await readFile(new URL('../src/themes/paper/theme.css', import.meta.url), 'utf8');
  const checked = validateLocalTheme({ manifest: { name: 'Workshop', schemes: ['light', 'dark'] }, css, files: {} });
  assert.ok(checked.ok);
  return JSON.stringify(packLocalTheme(checked.value));
}

function fakeBrowser(context: { after(fn: () => void): void }, stored: string) {
  const none = () => undefined;
  const root = { dataset: {}, style: { setProperty: none, removeProperty: none }, toggleAttribute: none };
  Object.assign(globalThis, {
    document: { documentElement: root, getElementById: () => null, createElement: () => ({}), head: { appendChild: none } },
    matchMedia: () => ({ matches: false, addEventListener: none, removeEventListener: none }),
    localStorage: { getItem: (key: string) => key === customKey ? stored : '{"theme":"custom"}', setItem: blocked, removeItem: blocked },
  });
  context.after(() => { for (const key of ['document', 'matchMedia', 'localStorage']) Reflect.deleteProperty(globalThis, key); });
}

test('removing a design system still applies when storage refuses the delete', async context => {
  fakeBrowser(context, await storedTheme());
  const hook = runHook(useAppearance);
  assert.equal(hook.current.preference.theme, 'custom');
  hook.current.remove();
  await hook.settle();
  assert.equal(hook.current.preference.theme, 'ember');
  assert.equal(hook.current.custom, undefined);
  hook.unmount();
});
