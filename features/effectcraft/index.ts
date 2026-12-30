import { isNativeCraftAsset, Refusal, type CraftRelease, type ModuleDefinition, type ModuleAsset } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import catalog from './catalog/0.27.0.json' with { type: 'json' };
import unavailable from './catalog/0.27.0.unavailable.json' with { type: 'json' };
import { effectcraftEditor } from './editor.js';
import { effectcraftEngineArtifact } from './engine-artifact.js';
import { effectcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { effectTools } from './src/tools.js';
import { effectHygiene, type EffectEdit, type EffectFormat, type EffectInspection, type EffectRead } from './contracts.js';

export { catalog as effectcraftCatalog, effectcraftEditor, effectcraftEngineArtifact, effectcraftManifest };

export const effectcraftRelease: CraftRelease = { ...effectcraftEngineArtifact, notices, sandbox: 'staging-only' };

type EffectEngine = DocumentEngine<EffectEdit, EffectRead, EffectInspection, EffectFormat>;

function checkVideo(source: ModuleAsset) {
  if (source.kind !== 'video') throw new Refusal('invalid_input', 'Choose a Library MP4, MOV or WebM video.');
}

/** The Library media EffectCraft imports, by the extension it reads each from. */
const media: Partial<Record<ModuleAsset['mime'], string>> = {
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
  'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/aiff': 'aiff',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
};

function documentName(asset: ModuleAsset) {
  const extension = isNativeCraftAsset(asset, 'effectcraft') ? 'ecproj' : media[asset.mime];
  if (!extension) throw new Refusal('invalid_input', 'Choose Library video, audio, a picture or an EffectCraft project.');
  return stem(asset.name) + '.' + extension;
}

export function effectcraftModule(engine: EffectEngine, custom: boolean, access?: DocumentAccess): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: effectcraftManifest, editor: effectcraftEditor,
      engine: { artifact: effectcraftRelease, files: effectcraftEditor.files, custom },
    },
    catalog: createCatalogs(catalog.engine, [catalog], { unavailable: [unavailable] }).listingFor(catalog.version),
    hygiene: effectHygiene, source: checkVideo, engine, tools: effectTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'effectcraft', version: effectcraftRelease.version, label: 'EffectCraft', namespace: 'effect', noun: 'project',
    accepts: 'video, audio, a picture or an EffectCraft project',
    documentName,
    adds: asset => !isNativeCraftAsset(asset, 'effectcraft'),
    example: { command: 'layer.newText', params: { text: 'Title' } },
    saveNote: 'The project is saved as an EffectCraft project; footage stays in its own Library items.',
  }, access);
}
