import { isNativeCraftAsset, Refusal, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import catalog from './catalog/0.7.4.json' with { type: 'json' };
import unavailable from './catalog/0.7.4.unavailable.json' with { type: 'json' };
import { textureHygiene } from './contracts.js';
import { texturecraftEditor } from './editor.js';
import { textureEditorActions, type TextureEngine } from './src/editor-actions.js';
import { texturecraftEngineArtifact } from './engine-artifact.js';
import { texturecraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { textureTools } from './src/tools.js';

export * from './contracts.js';
export { texturecraftEditor, texturecraftEngineArtifact, texturecraftManifest };
export const texturecraftRelease: CraftRelease = {
  ...texturecraftEngineArtifact, notices, versionOutput: 'build-suffix', sandbox: 'staging-only',
};
const commands = createCatalogs('texturecraft-cli', [catalog], { unavailable: [unavailable], revertTool: textureHygiene.revertTool }).listingFor(texturecraftRelease.version);

type Options = { engine: TextureEngine; customEngine: boolean; access?: DocumentAccess };

export function texturecraftModule({ engine, customEngine, access }: Options): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: texturecraftManifest, editor: texturecraftEditor,
      engine: { artifact: texturecraftRelease, files: texturecraftEditor.files, custom: customEngine },
    },
    engine, catalog: commands, hygiene: textureHygiene, tools: textureTools,
    source(source) {
      if (source.mime !== 'application/x-craft-project') throw new Refusal('invalid_input', 'Choose a TextureCraft project from the Library.');
    },
  });
  return withDocumentTools(jobs, {
    moduleId: 'texturecraft', version: texturecraftRelease.version, label: 'TextureCraft', namespace: 'texture', noun: 'texture project',
    accepts: 'a TextureCraft project',
    documentName(asset) {
      if (!isNativeCraftAsset(asset, 'texturecraft')) throw new Refusal('invalid_input', 'Choose a TextureCraft project from the Library.');
      return stem(asset.name) + '.tcraft';
    },
    example: { command: 'layer.add.fill', params: { name: 'Red paint', color: '#c0392b' } },
    engine: engine && textureEditorActions(engine),
  }, access);
}
