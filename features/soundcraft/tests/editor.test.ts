import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { soundcraftEditor, soundcraftEngineArtifact, soundcraftManifest } from '../index.js';

test('the module frames its own pinned web build and keeps the audio tools page', () => {
  const manifest = moduleManifest.parse(soundcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/soundcraft/editor', 'soundcraft'], ['/modules/soundcraft/edit', 'soundcraft.edit'],
  ]);
  assert.equal(manifest.routes[0]?.editor?.panel.place, 'beside');
  assert.equal(soundcraftEditor.files.version, soundcraftEngineArtifact.version);
  assert.equal(soundcraftEditor.version, soundcraftEngineArtifact.version);
});
