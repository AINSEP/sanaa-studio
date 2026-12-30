import { isNativeCraftAsset, Refusal, type CraftRelease, type ModuleAsset, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import catalog from './catalog/0.21.1.json' with { type: 'json' };
import unavailable from './catalog/0.21.1.unavailable.json' with { type: 'json' };
import { filmHygiene, type FilmInput, type FilmInspection, type FilmFormat } from './contracts.js';
import notices from './release-notices.json' with { type: 'json' };
import { filmcraftEditor } from './editor.js';
import { filmcraftEngineArtifact } from './engine-artifact.js';
import { filmcraftManifest } from './manifest.js';
import { filmTools } from './src/tools.js';

export { filmcraftEditor } from './editor.js';
export { filmcraftEngineArtifact } from './engine-artifact.js';
export { filmcraftManifest } from './manifest.js';
export * from './contracts.js';

export const filmcraftRelease: CraftRelease = { ...filmcraftEngineArtifact, notices, sandbox: 'staging-only' };

/** The Library media FilmCraft imports, by the extension it reads each from. */
const media: Partial<Record<ModuleAsset['mime'], string>> = {
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
  'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/aiff': 'aiff',
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
};

function documentName(asset: ModuleAsset) {
  const extension = isNativeCraftAsset(asset, 'filmcraft') ? 'fcproj' : media[asset.mime];
  if (!extension) throw new Refusal('invalid_input', 'Choose Library video, audio, a picture or a FilmCraft project.');
  return stem(asset.name) + '.' + extension;
}

type FilmOptions = { engine?: DocumentEngine<FilmInput, undefined, FilmInspection, FilmFormat>; customEngine?: boolean; access?: DocumentAccess };

export function filmcraftModule(options: FilmOptions = {}): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: filmcraftManifest, editor: filmcraftEditor,
      engine: { artifact: filmcraftRelease, files: filmcraftEditor.files, custom: options.customEngine },
    },
    engine: options.engine, catalog: createCatalogs('filmcraft-cli', [catalog], { unavailable: [unavailable] }).listingFor(filmcraftRelease.version), hygiene: filmHygiene, tools: filmTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'filmcraft', version: filmcraftRelease.version, label: 'FilmCraft', namespace: 'film', noun: 'project',
    accepts: 'video, audio, a picture or a FilmCraft project',
    documentName,
    adds: asset => !isNativeCraftAsset(asset, 'filmcraft'),
    example: { command: 'graphics.newText', params: { text: 'Title' } },
    saveNote: 'The project is saved as a FilmCraft project; footage stays in its own Library items.',
  }, options.access);
}
