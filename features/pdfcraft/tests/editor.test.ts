import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleManifest } from '@sanaa/contracts';
import { pdfcraftEditor, pdfcraftEngineArtifact, pdfcraftManifest, pdfcraftModule } from '../index.js';

test('the module frames its own pinned web build and keeps the PDF tools page', () => {
  const manifest = moduleManifest.parse(pdfcraftManifest);
  assert.deepEqual(manifest.routes.map(route => [route.path, route.editor?.moduleId ?? route.viewKey]), [
    ['/modules/pdfcraft/editor', 'pdfcraft'], ['/modules/pdfcraft/documents', 'pdfcraft.page'],
  ]);
  assert.equal(manifest.routes[0]?.editor?.panel.place, 'beside');
  assert.equal(pdfcraftEditor.files.version, pdfcraftEngineArtifact.version);
  assert.equal(pdfcraftEditor.version, pdfcraftEngineArtifact.version);
  const definition = pdfcraftModule();
  assert.equal(definition.editor, pdfcraftEditor);
  assert.equal(definition.engine?.files, pdfcraftEditor.files);
});
