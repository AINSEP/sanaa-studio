import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { filmcraftEditor, filmcraftEngineArtifact, filmcraftManifest } from '../index.js';

test('the module frames its own pinned web build and keeps the video tools page', () => {
  const manifest = moduleManifest.parse(filmcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/filmcraft/editor', 'filmcraft'], ['/modules/filmcraft/overview', 'filmcraft.overview'],
  ]);
  assert.equal(manifest.routes[0]?.editor?.panel.place, 'over'); // the chat covers its right end, so the editor keeps full width
  assert.equal(filmcraftEditor.files.version, filmcraftEngineArtifact.version);
  assert.equal(filmcraftEditor.version, filmcraftEngineArtifact.version);
});
