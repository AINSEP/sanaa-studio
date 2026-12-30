import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { ColorScheme, EditorDocumentPort } from '@sanaa/contracts';
import { editorPageCss } from '../appearance-build.js';
import { dressEditor } from '../src/editor-frame/theme.js';

function tab(visibilityState: 'visible' | 'hidden') {
  const listeners = new Set<() => void>();
  const page = {
    visibilityState, addEventListener: (_type: string, listener: () => void) => { listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
  };
  const show = () => { page.visibilityState = 'visible'; listeners.forEach(listener => listener()); };
  return { page: page as unknown as Document, show };
}

const editorWearing = (worn: ColorScheme[]) =>
  ({ theme: async (scheme: ColorScheme) => { worn.push(scheme); } }) as Partial<EditorDocumentPort> as EditorDocumentPort;

test('an editor is asked once, at once in a tab that shows', () => {
  const worn: ColorScheme[] = [];
  const { page, show } = tab('visible');
  dressEditor(editorWearing(worn), { scheme: 'light' }, page);
  show();
  assert.deepEqual(worn, ['light']);
});

test('a hidden tab asks when it next shows, unless the theme changed again first', () => {
  const worn: ColorScheme[] = [];
  const { page, show } = tab('hidden');
  dressEditor(editorWearing(worn), { scheme: 'light' }, page)();
  dressEditor(editorWearing(worn), { scheme: 'dark' }, page);
  assert.deepEqual(worn, []);
  show();
  assert.deepEqual(worn, ['dark']);
});

test('the dark colours reach Studio\'s own parts over an editor that stays dark, in light too', async () => {
  const css = editorPageCss(await readFile(new URL('../src/themes/ember/theme.css', import.meta.url), 'utf8'));
  const selectors = css.slice(0, css.indexOf('{')).split(',\n').map(selector => selector.trim());
  const inLight = selectors.filter(selector => !selector.includes('[data-editor-scheme="dark"]'));
  assert.deepEqual(inLight, [
    '.studio-shell[data-editor="true"] .studio-editor[data-dark]',
    '.studio-shell[data-editor="true"][data-editor-dark] .studio-menu-row',
  ]);
});

test('the light colours reach Studio\'s own parts only over an editor that turns light, without the highlight or the type', async () => {
  const css = editorPageCss(await readFile(new URL('../src/themes/ember/theme.css', import.meta.url), 'utf8'));
  const [, light] = css.split('}\n');
  assert.ok(light!.startsWith('.studio-shell[data-editor-scheme="light"][data-editor="true"]:not([data-editor-dark]) :is('), light);
  assert.match(light!, /--fg: #1f1f1f;/);
  assert.match(light!, /--muted: color-mix\(in srgb, #515151 70%, black\);/);
  assert.doesNotMatch(light!, /--highlight[\w-]*:|--font-|--space-/);
});
