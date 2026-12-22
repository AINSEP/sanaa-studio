import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { vectorcraftEditor, vectorcraftManifest, vectorcraftRelease } from '../index.js';

test('the module frames its own pinned web build and keeps the vector tools page', () => {
  const manifest = moduleManifest.parse(vectorcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/vectorcraft/editor', 'vectorcraft'], ['/modules/vectorcraft/workspace', 'vectorcraft.page'],
  ]);
  // Over VectorCraft's own column of panels, not beside it.
  assert.equal(manifest.routes[0]?.editor?.panel.place, undefined);
  // Its status rows, with the Snapping menu at the right, stay in reach under the chat.
  assert.equal(manifest.routes[0]?.editor?.panel.bottom, 48);
  assert.equal(vectorcraftEditor.files.version, vectorcraftRelease.version);
  assert.equal(vectorcraftEditor.version, vectorcraftRelease.version);
});
