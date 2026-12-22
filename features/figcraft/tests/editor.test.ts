import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { figcraftEditor, figcraftManifest, figcraftRelease } from '../index.js';

test('the module frames its own pinned web build and keeps the documents page', () => {
  const manifest = moduleManifest.parse(figcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/figcraft/editor', 'figcraft'], ['/modules/figcraft/documents', 'figcraft.documents'],
  ]);
  assert.equal(manifest.routes[0]?.editor?.panel.place, 'beside');
  // Without `control` the build publishes no window.figcraft, so nothing could run a command.
  assert.equal(manifest.routes[0]?.editor?.query, 'host=parent&control');
  assert.equal(figcraftEditor.files.version, figcraftRelease.version);
  assert.equal(figcraftEditor.version, figcraftRelease.version);
});
