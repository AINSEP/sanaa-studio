import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { exampleId, renderPresets, renderPresetId, type Asset } from '@sanaa/contracts';
import { AssetPreview } from '../src/pages/LibraryPage.js';
import { renderInput } from '../src/pages/project-model.js';

test('render presets have unique IDs and even dimensions', () => {
  assert.equal(new Set(renderPresetId.options).size, 4);
  for (const { width, height } of Object.values(renderPresets)) {
    assert.ok(width > 0 && height > 0);
    assert.equal(width % 2 + height % 2, 0);
  }
});

test('project.render sends the current revision and checkbox value', () => {
  const project = { id: exampleId, revision: 3 };
  const data = new FormData();
  data.set('preset', 'vertical-1080p');
  assert.equal(renderInput(project, data).burnCaptions, false);
  data.set('burnCaptions', 'on');
  assert.deepEqual(renderInput(project, data), { ...project, preset: 'vertical-1080p', burnCaptions: true });
});

test('Library caption previews have neither video nor image elements', () => {
  const asset: Asset = { id: exampleId, mime: 'application/x-subrip', name: 'captions.srt', bytes: 32,
    blob: 'a'.repeat(64), folderId: null, trashedAt: null, createdAt: 0, probe: {}, provenance: null };
  const html = renderToStaticMarkup(createElement(AssetPreview, { asset, trashed: false }));
  assert.doesNotMatch(html, /<(video|img)\b/);
});
