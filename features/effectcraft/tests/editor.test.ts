import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { effectcraftEditor, effectcraftEngineArtifact, effectcraftManifest } from '../index.js';

test('the module frames its own pinned web build, without its service worker, and keeps the effect tools page', () => {
  const manifest = moduleManifest.parse(effectcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/effectcraft/editor', 'effectcraft'], ['/modules/effectcraft/overview', 'effectcraft.page'],
  ]);
  assert.deepEqual(manifest.routes[0]?.editor?.panel, { width: 305, top: 66 });
  assert.match(effectcraftEditor.query ?? '', /(^|&)nosw(&|$)/);
  assert.equal(effectcraftEditor.files.version, effectcraftEngineArtifact.version);
  assert.equal(effectcraftEditor.version, effectcraftEngineArtifact.version);
});
