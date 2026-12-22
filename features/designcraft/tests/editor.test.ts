import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { designcraftEditor, designcraftEngineArtifact, designcraftManifest } from '../index.js';

test('the module frames its own pinned web build and keeps the page layout tools page', () => {
  const manifest = moduleManifest.parse(designcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/designcraft/editor', 'designcraft'], ['/modules/designcraft/documents', 'designcraft.documents'],
  ]);
  assert.deepEqual(manifest.routes[0]?.editor?.panel, { width: 260, top: 33, place: 'over' });
  assert.equal(designcraftEditor.files.version, designcraftEngineArtifact.version);
  assert.equal(designcraftEditor.version, designcraftEngineArtifact.version);
});
