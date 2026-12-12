import { Refusal, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import catalog from './catalog/0.21.0.json' with { type: 'json' };
import { soundHygiene, type SoundEdit, type SoundFormat, type SoundInspect } from './contracts.js';
import { soundcraftEngineArtifact } from './engine-artifact.js';
import { soundcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { soundTools } from './src/tools.js';

export { soundcraftEngineArtifact, soundcraftManifest };
export const soundcraftRelease: CraftRelease = {
  ...soundcraftEngineArtifact, notices, versionOutput: 'build-suffix', sandbox: 'staging-only',
};
const commands = createCatalogs('soundcraft-cli', [catalog]).listingFor(soundcraftRelease.version);

export function soundcraftModule(options: { engine: DocumentEngine<SoundEdit, SoundInspect, string, SoundFormat>; customEngine: boolean }): ModuleDefinition {
  return documentModule({
    definition: { manifest: soundcraftManifest, engine: { artifact: soundcraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: commands, hygiene: soundHygiene, tools: soundTools,
    source(source) {
      if (source.kind !== 'audio' && source.kind !== 'video') throw new Refusal('invalid_input', 'Choose Library audio or video.');
    },
  });
}
