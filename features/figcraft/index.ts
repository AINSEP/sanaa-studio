import { engineArtifact, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import { figcraftEditor } from './editor.js';
import { figcraftEngineArtifact } from './engine-artifact.js';
import { figcraftManifest } from './manifest.js';
import { figHygiene, figSourceExtension, type FigCraftEdit, type FigCraftFormat, type FigCraftInspect } from './contracts.js';
import catalog from './catalog/0.21.0.json' with { type: 'json' };
import unavailable from './catalog/0.21.0.unavailable.json' with { type: 'json' };
import notices from './release-notices.json' with { type: 'json' };
import { figTools } from './src/tools.js';

export { figcraftEditor } from './editor.js';
export { figcraftEngineArtifact } from './engine-artifact.js';
export { figcraftManifest } from './manifest.js';
export { figcraftToolContracts } from './contracts.js';

export const figcraftRelease: CraftRelease = { ...engineArtifact.parse({ ...figcraftEngineArtifact, sandbox: 'staging-only' }), notices };
const catalogs = createCatalogs(catalog.engine, [catalog], { unavailable: [unavailable] });

type Options = {
  engine?: DocumentEngine<FigCraftEdit, FigCraftInspect, { assetId: string; text: string }, FigCraftFormat>; customEngine?: boolean; access?: DocumentAccess;
};

export function figcraftModule(options: Options = {}): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: figcraftManifest, editor: figcraftEditor,
      engine: { artifact: figcraftRelease, files: figcraftEditor.files, custom: options.customEngine },
    },
    engine: options.engine, catalog: catalogs.listingFor(figcraftRelease.version), hygiene: figHygiene,
    source: figSourceExtension, tools: figTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'figcraft', version: figcraftRelease.version, label: 'FigCraft', namespace: 'fig', noun: 'design',
    accepts: 'a FigCraft, Figma, Penpot, design JSON, SVG, PNG, JPEG or WebP file',
    documentName: asset => stem(asset.name) + '.' + figSourceExtension(asset),
    example: { command: 'node.create', params: { type: 'rectangle', x: 40, y: 40, width: 200, height: 120 } },
    saveNote: 'It is saved as a FigCraft (.figcraft) document, whatever it was opened from.',
  }, options.access);
}
