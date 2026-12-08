import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { checkThemePackage, effectiveTokens, requiredTokens, resolveToken } from '@jini-ai/theming';
import { dockMax, dockMin, dockWantsEscape, dockWidth } from '../src/shell/dock-state.js';
import { themeIds } from '../src/themes/preference.js';
import { shellRoute } from '../src/shell/navigation.js';

test('the shell recognizes Chat and utility routes without adding workspace tools', () => {
  assert.equal(shellRoute('/chat'), '/chat');
  assert.equal(shellRoute('/activity'), '/activity');
  assert.equal(shellRoute('/settings'), '/settings');
  assert.equal(shellRoute('/appearance'), '/appearance');
  assert.equal(shellRoute('/memory'), '/memory');
  assert.equal(shellRoute('/canvas/example'), '/canvas');
  assert.equal(shellRoute('/something-else'), '/library');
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
