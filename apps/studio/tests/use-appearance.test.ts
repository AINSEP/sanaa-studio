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

/** The two files of a design system folder. The stylesheet arrives when `css` does. */
function themeFolder(css: Promise<string>) {
  const file = (name: string, text: () => Promise<string>) => ({ name, size: 10, webkitRelativePath: 'mine/' + name, text }) as unknown as File;
  return [file('manifest.json', async () => JSON.stringify({ name: 'Mine', schemes: ['light', 'dark'] })), file('theme.css', () => css)];
}

test('an install that was overtaken says that it did not happen', async context => {
  fakeBrowser(context, await storedTheme());
  localStorage.setItem = () => undefined;
  const css = await readFile(new URL('../src/themes/paper/theme.css', import.meta.url), 'utf8');
  const hook = runHook(useAppearance);
  let arrive!: (css: string) => void;
  const overtaken = hook.current.install(themeFolder(new Promise(resolve => { arrive = resolve; })));
  hook.current.remove();
  arrive(css);
  assert.equal(await overtaken, false);
  await hook.settle();
  assert.equal(hook.current.custom, undefined);
  assert.equal(await hook.current.install(themeFolder(Promise.resolve(css))), true);
  await hook.settle();
  assert.equal((hook.current.custom as { name: string } | undefined)?.name, 'Mine');
  hook.unmount();
});
