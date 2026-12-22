import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { materialcraftEditor, materialcraftRelease } from '../index.js';
import { materialcraftManifest } from '../manifest.js';

test('the module frames its own pinned web build and keeps the material tools page', () => {
  const manifest = moduleManifest.parse(materialcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/materialcraft/editor', 'materialcraft'], ['/modules/materialcraft/workspace', 'materialcraft.page'],
  ]);
  assert.equal(manifest.routes[0]?.editor?.panel.place, 'beside');
  assert.equal(materialcraftEditor.files.version, materialcraftRelease.version);
  assert.equal(materialcraftEditor.version, materialcraftRelease.version);
});
