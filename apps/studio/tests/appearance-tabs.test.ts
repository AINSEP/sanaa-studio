import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { accentInk, maxManifestBytes, maxPackageFontBytes, maxPackageFonts } from '@jini-ai/theming';
import { customKey, packLocalTheme, unpackLocalTheme, validateLocalTheme } from '../src/themes/custom-package.js';
import { importThemeFolder } from '../src/themes/theme-folder.js';
import { resolveTabBarKeyTarget, resolveTabBarTabIndex } from '@jini-ai/ui/tab-strip';
import { moveTabFocus } from '../src/shared/tabs.js';
import { appearanceKey, parseAppearance, readAppearance, resolvedScheme } from '../src/themes/preference.js';

const defaultAppearance = { theme: 'ember', scheme: 'dark', accent: null, font: 'theme' };
test('appearance starts in Ember dark, validates saved values and resolves system independently', () => {
  assert.deepEqual(parseAppearance(), defaultAppearance);
  assert.deepEqual(parseAppearance('not JSON'), defaultAppearance);
  assert.deepEqual(parseAppearance(null), defaultAppearance);
  assert.deepEqual(parseAppearance('false'), defaultAppearance);
  assert.deepEqual(parseAppearance('{"theme":"paper","scheme":"unsupported","accent":"red","font":4}'),
    { ...defaultAppearance, theme: 'paper', scheme: 'light' });
  assert.deepEqual(parseAppearance('{"theme":"weird","scheme":"cyan","accent":"#123","font":"unknown"}'), defaultAppearance);
  assert.deepEqual(parseAppearance('{"theme":"graphite","scheme":"light","accent":"#22AABB","font":"manrope"}'),
    { theme: 'graphite', scheme: 'light', accent: '#22aabb', font: 'manrope' });
  assert.notEqual(accentInk('#000000'), accentInk('#ffffff'));
  assert.equal(resolvedScheme('system', true), 'dark');
  assert.equal(resolvedScheme('system', false), 'light');
  assert.equal(resolvedScheme('light', true), 'light');
});

test('appearance reads the persisted choice at startup and survives unavailable storage', () => {
  const saved = '{"theme":"graphite","scheme":"system","font":"inter-tight","accent":"#123456"}';
  assert.deepEqual(readAppearance(key => key === appearanceKey ? saved : null),
    { preference: { theme: 'graphite', scheme: 'system', accent: '#123456', font: 'inter-tight' }, custom: undefined });
  assert.deepEqual(readAppearance(() => { throw new Error('Storage disabled'); }),
    { preference: defaultAppearance, custom: undefined });
  assert.deepEqual(parseAppearance('{"theme":"custom"}'), defaultAppearance);
});

const paperCss = () => readFile(new URL('../src/themes/paper/theme.css', import.meta.url), 'utf8');
const manifest = { name: 'Workshop', schemes: ['light', 'dark'] };
const file = (name: string, text: string, webkitRelativePath = 'Workshop/' + name) =>
  Object.defineProperty(new File([text], name), 'webkitRelativePath', { value: webkitRelativePath });

test('a local design system imports, persists, and is revalidated before boot', async () => {
  const files = [file('manifest.json', JSON.stringify(manifest)), file('theme.css', await paperCss())];
  const theme = await importThemeFolder(files);
  assert.equal(theme.name, manifest.name);
  const stored = JSON.stringify(packLocalTheme(theme));
  const state = readAppearance(key => key === customKey ? stored : '{"theme":"custom","scheme":"system"}');
  assert.deepEqual(state.preference, { ...defaultAppearance, theme: 'custom', scheme: 'system' });
  assert.equal(state.custom?.name, manifest.name);
  assert.equal(unpackLocalTheme('{"manifest":{}}'), undefined);
  assert.deepEqual(readAppearance(key => key === customKey ? 'bad' : '{"theme":"custom"}').preference, defaultAppearance);
});

test('design systems reject remote font imports, unlisted families, invalid WOFF2 and invalid folders', async () => {
  const css = await paperCss();
  assert.equal(validateLocalTheme({ manifest, css: '@import url("https://example.invalid/font.css");' + css, files: {} }).ok, false);
  assert.equal(validateLocalTheme({ manifest, css: css.replaceAll('Inter Tight Variable', 'Unlisted Typeface'), files: {} }).ok, false);
  const fontManifest = { ...manifest, fonts: [{ file: 'fonts/custom.woff2', family: 'Custom', style: 'normal', weight: '100 900' }] };
  assert.equal(validateLocalTheme({ manifest: fontManifest, css, files: { 'fonts/custom.woff2': new Uint8Array(50) } }).ok, false);
  await assert.rejects(importThemeFolder([file('theme.css', css)]), /needs manifest.json/);
  await assert.rejects(importThemeFolder([file('manifest.json', 'not json'), file('theme.css', css)]), /not valid JSON/);
});

const tabs = [{ id: 'all', label: 'All' }, { id: 'images', label: 'Images', disabled: true }, { id: 'trash', label: 'Trash' }];
test('the Tabs keyboard primitive wraps, skips disabled tabs, and only exposes one tab stop', () => {
  assert.equal(resolveTabBarKeyTarget({ tabs, activeId: 'all', key: 'ArrowRight' }), 2);
  assert.equal(resolveTabBarKeyTarget({ tabs, activeId: 'all', key: 'ArrowLeft' }), 2);
  assert.equal(resolveTabBarKeyTarget({ tabs, activeId: 'trash', key: 'ArrowRight' }), 0);
  assert.equal(resolveTabBarKeyTarget({ tabs, activeId: 'trash', key: 'Home' }), 0);
  assert.equal(resolveTabBarKeyTarget({ tabs, activeId: 'all', key: 'End' }), 2);
  assert.equal(resolveTabBarKeyTarget({ tabs, activeId: 'all', key: 'Tab' }), null);
  assert.deepEqual(tabs.map(tab => resolveTabBarTabIndex({ tabs, activeId: 'trash', tab })), [-1, -1, 0]);
});

test('the horizontal Tabs key handler selects and moves focus together', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'Element');
  class TabElement { closest() { return this; } }
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: TabElement });
  try {
    const result: string[] = [];
    const event = { key: 'ArrowRight', target: new TabElement(), preventDefault: () => result.push('prevented'),
      currentTarget: { querySelectorAll: () => [{}, {}, { focus: () => result.push('focused') }] } };
    moveTabFocus({ event: event as unknown as Parameters<typeof moveTabFocus>[0]['event'], tabs, active: 'all',
      select: id => result.push(id) });
    assert.deepEqual(result, ['prevented', 'trash', 'focused']);
  } finally {
    if (old) Object.defineProperty(globalThis, 'Element', old);
    else Reflect.deleteProperty(globalThis, 'Element');
  }
});

test('a font role may point at another token, and an empty family is refused', async () => {
  const css = await paperCss();
  const display = /--font-display: [^;]+;/g;
  const check = (value: string) => validateLocalTheme({ manifest, css: css.replace(display, '--font-display: ' + value + ';'), files: {} }).ok;
  assert.equal(check('var(--font-ui)'), true);
  assert.equal(check('var(--missing, serif)'), true);
  assert.equal(check('var(--missing)'), false);
  assert.equal(check("''"), false);
  assert.equal(check(''), false);
});

test('theme imports refuse duplicate font filenames and files outside the fonts folder', async () => {
  const base = [file('manifest.json', JSON.stringify(manifest)), file('theme.css', await paperCss())];
  const font = file('custom.woff2', 'content', 'Workshop/fonts/custom.woff2');
  await assert.rejects(importThemeFolder([...base, font, font]), {
    message: 'Every WOFF2 file needs a unique filename.',
  });
  await assert.rejects(importThemeFolder([...base, file('custom.woff2', 'content')]), {
    message: 'Place the WOFF2 files in the fonts folder.',
  });
});

test('theme imports refuse oversized manifests before parsing and enforce the font count', async () => {
  const css = file('theme.css', await paperCss());
  await assert.rejects(importThemeFolder([file('manifest.json', ' '.repeat(maxManifestBytes + 1)), css]), {
    message: 'The design system files are too large.',
  });
  const fonts = Array.from({ length: maxPackageFonts + 1 }, (_, index) => file(index + '.woff2', 'content', 'Workshop/fonts/' + index + '.woff2'));
  await assert.rejects(importThemeFolder([file('manifest.json', JSON.stringify(manifest)), css, ...fonts]), {
    // The sentence is translated whole, so this ties its numbers to Jini's limits.
    message: `Use up to ${maxPackageFonts} WOFF2 files, at most ${maxPackageFontBytes / 1024 ** 2} MB each.`,
  });
});
