import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { deckcraftEditor, deckcraftEngineArtifact, deckcraftManifest } from '../index.js';

test('the module frames its own pinned web build and keeps the presentation tools page', () => {
  const manifest = moduleManifest.parse(deckcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/deckcraft/editor', 'deckcraft'], ['/modules/deckcraft/overview', 'deckcraft.page'],
  ]);
  assert.equal(manifest.routes[0]?.editor?.panel.place, 'beside');
  assert.equal(deckcraftEditor.files.version, deckcraftEngineArtifact.version);
  assert.equal(deckcraftEditor.version, deckcraftEngineArtifact.version);
});
