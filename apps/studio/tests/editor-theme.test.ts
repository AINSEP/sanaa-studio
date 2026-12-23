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
  const show = () => { page.visibilityState = 'visible'; for (const listener of [...listeners]) listener(); };
  return { page: page as unknown as Document, show };
}

const editorWearing = (worn: ColorScheme[]) =>
  ({ theme: async (scheme: ColorScheme) => { worn.push(scheme); } }) as Partial<EditorDocumentPort> as EditorDocumentPort;

test('an editor is asked once, at once in a tab that shows', () => {
  const worn: ColorScheme[] = [];
  const { page, show } = tab('visible');
  dressEditor(editorWearing(worn), 'light', page);
  show();
  assert.deepEqual(worn, ['light']);
});

test('a hidden tab asks when it next shows, unless the theme changed again first', () => {
  const worn: ColorScheme[] = [];
  const { page, show } = tab('hidden');
  dressEditor(editorWearing(worn), 'light', page)();
  dressEditor(editorWearing(worn), 'dark', page);
  assert.deepEqual(worn, []);
  show();
  assert.deepEqual(worn, ['dark']);
});

test('the dark colours reach Studio\'s own parts over an editor that stays dark, in light too', async () => {
  const css = editorPageCss(await readFile(new URL('../src/themes/ember/theme.css', import.meta.url), 'utf8'));
  const selectors = css.slice(0, css.indexOf('{')).split(',\n').map(selector => selector.trim());
  const inLight = selectors.filter(selector => !selector.includes('[data-color-scheme="dark"]'));
  assert.deepEqual(inLight, [
    '.studio-shell[data-editor="true"] .studio-editor[data-dark]',
    '.studio-shell[data-editor="true"][data-editor-dark] .studio-menu-row',
  ]);
});
