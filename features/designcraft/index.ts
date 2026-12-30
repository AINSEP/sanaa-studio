import { engineArtifact, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import { designcraftEditor } from './editor.js';
import { designcraftEngineArtifact } from './engine-artifact.js';
import { designcraftManifest } from './manifest.js';
import { designHygiene, designSourceExtension } from './contracts.js';
import { designEditorActions, type DesignEngine } from './src/editor-actions.js';
import catalog from './catalog/0.23.0.json' with { type: 'json' };
import notices from './release-notices.json' with { type: 'json' };
import { designTools, textNote } from './src/tools.js';

export { designcraftEditor } from './editor.js';
export { designcraftEngineArtifact } from './engine-artifact.js';
export { designcraftManifest } from './manifest.js';
export { designToolContracts } from './contracts.js';

export const designcraftRelease: CraftRelease = { ...engineArtifact.parse({ ...designcraftEngineArtifact, sandbox: 'staging-only' }), notices };
const catalogs = createCatalogs(catalog.engine, [catalog], [], designHygiene);

type Options = { engine?: DesignEngine; customEngine?: boolean; access?: DocumentAccess };

export function designcraftModule({ engine, customEngine, access }: Options = {}): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: designcraftManifest, editor: designcraftEditor,
      engine: { artifact: designcraftRelease, files: designcraftEditor.files, custom: customEngine },
    },
    engine, catalog: catalogs.listingFor(designcraftRelease.version), hygiene: designHygiene,
    source: designSourceExtension, tools: designTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'designcraft', version: designcraftRelease.version, label: 'DesignCraft', namespace: 'design', noun: 'layout',
    accepts: 'a DesignCraft or IDML document',
    documentName: asset => stem(asset.name) + '.' + designSourceExtension(asset),
    example: { command: 'frame.create', params: { rect: [36, 36, 300, 100], content: 'text', text: 'Heading' } },
    saveNote: 'It is saved in DesignCraft\'s own format, also when an IDML file was opened.',
    editHint: textNote,
    engine: engine && designEditorActions(engine),
  }, access);
}
