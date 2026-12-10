import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { checkThemePackage, effectiveTokens, requiredTokens, resolveToken } from '@jini-ai/theming';
import { dockMax, dockMin, dockWantsEscape, dockWidth } from '../src/shell/dock-state.js';
import { themeIds } from '../src/themes/preference.js';
import { builtinRoutes, createRouteTable } from '@sanaa/contracts';
import { resolveRoute } from '../src/shell/navigation.js';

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
