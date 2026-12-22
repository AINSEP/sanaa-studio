import { isNativeCraftAsset, Refusal, type CraftRelease, type ModuleAsset, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import catalog from './catalog/0.21.0.json' with { type: 'json' };
import { soundHygiene, type SoundEdit, type SoundFormat, type SoundInspect } from './contracts.js';
import { soundcraftEditor } from './editor.js';
import { soundcraftEngineArtifact } from './engine-artifact.js';
import { soundcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { soundTools } from './src/tools.js';

export { soundcraftEditor, soundcraftEngineArtifact, soundcraftManifest };
export const soundcraftRelease: CraftRelease = {
  ...soundcraftEngineArtifact, notices, versionOutput: 'build-suffix', sandbox: 'staging-only',
};
const commands = createCatalogs('soundcraft-cli', [catalog]).listingFor(soundcraftRelease.version);

/** The Library media SoundCraft takes, by the extension it reads each from. It takes the sound of a video. */
const media: Partial<Record<ModuleAsset['mime'], string>> = {
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
  'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/aiff': 'aiff',
};

/** A saved session is one `.scraftz` with its sound; a `.scraft` alone is one without. */
function documentName(asset: ModuleAsset) {
  const bundle = asset.name.toLowerCase().endsWith('.scraft') ? 'scraft' : 'scraftz';
  const extension = isNativeCraftAsset(asset, 'soundcraft') ? bundle : media[asset.mime];
  if (!extension) throw new Refusal('invalid_input', 'Choose Library audio, video or a SoundCraft session.');
  return stem(asset.name) + '.' + extension;
}

type SoundOptions = { engine: DocumentEngine<SoundEdit, SoundInspect, string, SoundFormat>; customEngine: boolean; access?: DocumentAccess };

export function soundcraftModule(options: SoundOptions): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: soundcraftManifest, editor: soundcraftEditor,
      engine: { artifact: soundcraftRelease, files: soundcraftEditor.files, custom: options.customEngine },
    },
    engine: options.engine, catalog: commands, hygiene: soundHygiene, tools: soundTools,
    source(source) {
      if (source.kind !== 'audio' && source.kind !== 'video') throw new Refusal('invalid_input', 'Choose Library audio or video.');
    },
  });
  return withDocumentTools(jobs, {
    moduleId: 'soundcraft', version: soundcraftRelease.version, label: 'SoundCraft', namespace: 'sound', noun: 'session',
    accepts: 'audio, video or a SoundCraft session',
    documentName,
    adds: asset => !isNativeCraftAsset(asset, 'soundcraft'),
    example: { command: 'track.new', params: { count: 1, name: 'Voice' } },
    saveNote: 'The session is saved as one SoundCraft bundle that holds its sound.',
  }, options.access);
}
