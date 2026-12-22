import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { lightcraftEditor, lightcraftManifest, lightcraftRelease } from '../index.js';

test('the module frames its own pinned web build and keeps the develop page where it was', () => {
  const manifest = moduleManifest.parse(lightcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/lightcraft/editor', 'lightcraft'], ['/modules/lightcraft/develop', 'lightcraft.page'],
  ]);
  assert.equal(manifest.routes[1]?.label, 'Develop photos');
  // Over LightCraft's own edit panel, not beside it.
  assert.equal(manifest.routes[0]?.editor?.panel.place, undefined);
  assert.equal(lightcraftEditor.files.version, lightcraftRelease.version);
  assert.equal(lightcraftEditor.version, lightcraftRelease.version);
});
