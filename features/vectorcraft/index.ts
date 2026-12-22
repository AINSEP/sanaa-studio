import { isNativeCraftAsset, Refusal, type ModuleAsset, type ModuleDefinition } from '@sanaa/contracts';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import { vectorHygiene, type VectorEdit, type VectorInspect } from './contracts.js';
import { vectorcraftEditor } from './editor.js';
import { vectorcraftRelease } from './engine-artifact.js';
import { vectorcraftManifest } from './manifest.js';
import { vectorCatalog, vectorSource, vectorTools } from './src/tools.js';

export { vectorcraftEditor, vectorcraftManifest, vectorcraftRelease };

const extensions: Readonly<Record<string, string>> = {
  'image/svg+xml': '.svg', 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp',
};

/** The name the editor is given for a Library file: it reads the format from the extension. */
function editorName(asset: ModuleAsset) {
  if (isNativeCraftAsset(asset, 'vectorcraft')) return stem(asset.name) + '.vectorcraft';
  const extension = extensions[asset.mime];
  if (!extension) throw new Refusal('invalid_input', 'Choose a Library SVG, PDF, PNG, JPEG, WebP or VectorCraft file.');
  return stem(asset.name) + extension;
}

type Options = { engine?: DocumentEngine<VectorEdit, VectorInspect, { text: string }>; customEngine?: boolean; access?: DocumentAccess };

export function vectorcraftModule({ engine, customEngine, access }: Options): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: vectorcraftManifest, editor: vectorcraftEditor,
      engine: { artifact: vectorcraftRelease, files: vectorcraftEditor.files, custom: customEngine },
    },
    engine, catalog: vectorCatalog, hygiene: vectorHygiene, source: vectorSource, tools: vectorTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'vectorcraft', version: vectorcraftRelease.version, label: 'VectorCraft', namespace: 'vector', noun: 'artwork',
    accepts: 'an SVG, PDF, PNG, JPEG, WebP or VectorCraft file',
    documentName: editorName,
    example: { command: 'shape.rectangle', params: { x: 20, y: 20, width: 120, height: 80 } },
    saveNote: 'An SVG or PDF stays that format, which keeps the artwork but not everything VectorCraft holds; a picture is saved as a VectorCraft project.',
  }, access);
}
