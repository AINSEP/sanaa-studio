import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement, type ChangeEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { effectiveTokens } from '@jini-ai/theming';
import type { CanvasInspectorContext, SelectedImage } from '@sanaa/contracts';
import { AdjustPanel } from '@sanaa/photocraft/ui';
import { usePhotoPanel } from '../../../features/photocraft/ui/hooks.js';
import { runHook } from './run-hook.js';
import { dictionaries } from '../src/i18n.js';
import { themeIds } from '../src/themes/preference.js';

const english = dictionaries.en as Record<string, string>;
const context = (selectedImage?: SelectedImage): CanvasInspectorContext => ({
  t: key => english[key] ?? key, invoke: async () => undefined, read: async () => undefined, followJob: () => () => undefined,
  selectionIds: selectedImage ? [selectedImage.layerId] : [], selectedImage, assetUrl: id => '/api/assets/' + id,
});
const render = (selectedImage?: SelectedImage) => renderToStaticMarkup(createElement(I18nProvider, {
  dictionaries, initialLocale: 'en', children: createElement(AdjustPanel, { context: context(selectedImage) }) as ReactNode,
}));
const image: SelectedImage = { layerId: 'layer-1', assetId: 'asset-1', width: 40, height: 30, mime: 'image/png', missing: false };
const panelDirectory = fileURLToPath(new URL('../../../features/photocraft/ui/', import.meta.url));
const panelSources = async () => Promise.all((await readdir(panelDirectory, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile()).map(entry => readFile(join(entry.parentPath, entry.name), 'utf8')));

test('without a single image the Adjust panel is disabled and says how to enable it', () => {
  const markup = render();
  assert.match(markup, /Select one image layer to adjust it\./);
  assert.match(markup, /<fieldset[^>]*disabled/);
  assert.doesNotMatch(markup, /<img/);
});

test('a missing Library image disables the panel and asks for a relink', () => {
  const markup = render({ ...image, missing: true });
  assert.match(markup, /This image is missing from the Library\. Relink it before editing\./);
  assert.match(markup, /<fieldset[^>]*disabled/);
  assert.doesNotMatch(markup, /<img/, 'No preview is requested for a missing file.');
});

test('with an image the panel previews it locally and offers the sliders, Apply and the edit forms', () => {
  const markup = render(image);
  assert.match(markup, /src="\/api\/assets\/asset-1"/);
  assert.match(markup, /filter:brightness\(1\.00\) contrast\(1\.00\) saturate\(1\.00\)/);
  for (const name of ['brightness', 'contrast', 'saturation']) assert.match(markup, new RegExp('<input type="range"[^>]*name="' + name + '"'));
  for (const label of ['Apply', 'Crop', 'Resize', 'Export copy']) assert.match(markup, new RegExp('>' + label + '<'));
  assert.match(markup, /Checking PhotoCraft…/, 'Until the engine answers, edits stay disabled.');
});

test('the panel uses theme tokens only, and every token it uses is defined in light and dark for each theme', async () => {
  const sources = (await panelSources()).join('\n');
  assert.doesNotMatch(sources, /#[0-9a-f]{3,8}\b/i, 'No hex colors in module UI.');
  assert.doesNotMatch(sources, /\brgba?\(|\bhsla?\(/i, 'No literal colors in module UI.');
  const tokens = [...new Set([...sources.matchAll(/var\((--[a-z0-9-]+)\)/g)].map(match => match[1]!))];
  assert.ok(tokens.length > 0);
  for (const id of themeIds) {
    const css = await readFile(new URL('../src/themes/' + id + '/theme.css', import.meta.url), 'utf8');
    for (const scheme of ['light', 'dark'] as const) {
      const defined = effectiveTokens([css], scheme);
      for (const token of tokens) assert.ok(defined.has(token), id + ' ' + scheme + ' defines ' + token);
    }
  }
});

test('Studio loads PhotoCraft UI only through the lazy view map', async () => {
  const views = await readFile(new URL('../src/module-views.ts', import.meta.url), 'utf8');
  assert.match(views, /lazyView\('photocraft\.adjust', \(\) => import\('@sanaa\/photocraft\/ui'\)/);
  const studio = new URL('../src/', import.meta.url);
  for (const entry of await readdir(studio, { recursive: true })) {
    if (!/\.tsx?$/.test(entry)) continue;
    const text = await readFile(new URL(entry, studio), 'utf8');
    assert.doesNotMatch(text, /^\s*import\b[^;]*from\s+'@sanaa\/photocraft/m, entry + ' must not import PhotoCraft statically.');
  }
});

test('when the selected image changes, every render uses untouched sliders for that image', async () => {
  let selected = context(image);
  const seen: number[] = [];
  const panel = runHook(() => {
    const rendered = usePhotoPanel(selected);
    seen.push(rendered.sliders.brightness);
    return rendered;
  });
  try {
    await panel.settle();
    flushSync(() => panel.current.slide({ currentTarget: { name: 'brightness', value: '25' } } as ChangeEvent<HTMLInputElement>));
    assert.equal(panel.current.sliders.brightness, 25);
    selected = { ...selected, selectedImage: { ...image, assetId: 'asset-2' } };
    seen.length = 0;
    panel.rerender();
    assert.ok(seen.length > 0 && seen.every(brightness => brightness === 0));
  } finally {
    panel.unmount();
  }
});
