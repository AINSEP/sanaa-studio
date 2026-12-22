import type { ModuleDefinition } from '@sanaa/contracts';
import { documentModule } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import { materialHygiene } from './contracts.js';
import { materialcraftEditor } from './editor.js';
import { materialEditorActions, mcraftFromSbs, type MaterialEngine } from './src/editor-actions.js';
import { materialcraftRelease } from './engine-artifact.js';
import { materialcraftManifest } from './manifest.js';
import { materialCatalog, materialSource, materialTools } from './src/tools.js';

export { materialcraftEditor, materialcraftRelease };

type Options = { engine?: MaterialEngine; customEngine?: boolean; access?: DocumentAccess };

const stays = 'The edited package is opened beside the earlier one, which stays in MaterialCraft\'s Explorer.';

export function materialcraftModule({ engine, customEngine, access }: Options): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: materialcraftManifest, editor: materialcraftEditor,
      engine: { artifact: materialcraftRelease, files: materialcraftEditor.files, custom: customEngine },
    },
    engine, catalog: materialCatalog, hygiene: materialHygiene, source: materialSource, tools: materialTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'materialcraft', version: materialcraftRelease.version, label: 'MaterialCraft', namespace: 'material', noun: 'material package',
    accepts: 'a MaterialCraft .mcraft or .sbs package',
    documentName(asset) {
      materialSource(asset);
      return stem(asset.name) + (/\.sbs$/i.test(asset.name) ? '.sbs' : '.mcraft');
    },
    example: { command: 'graph.comment.add', params: { text: 'Surface detail' } },
    saveNote: 'It is saved as a .mcraft package, also when an .sbs file was opened.',
    editNote: stays,
    engine: engine && materialEditorActions(engine),
    prepare: engine && ((document, context) => mcraftFromSbs(engine, document, context)),
  }, access);
}
