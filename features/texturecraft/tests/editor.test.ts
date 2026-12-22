import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { texturecraftEditor, texturecraftEngineArtifact, texturecraftManifest } from '../index.js';

test('the module frames its own pinned web build and keeps the texture tools page', () => {
  const manifest = moduleManifest.parse(texturecraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/texturecraft/editor', 'texturecraft'], ['/modules/texturecraft/edit', 'texturecraft.edit'],
  ]);
  assert.equal(manifest.routes[0]?.editor?.panel.place, 'beside');
  assert.equal(texturecraftEditor.files.version, texturecraftEngineArtifact.version);
  assert.equal(texturecraftEditor.version, texturecraftEngineArtifact.version);
});
