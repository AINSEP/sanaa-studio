import { Refusal, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import catalog from './catalog/0.7.3.json' with { type: 'json' };
import { textureHygiene, type TextureEdit, type TextureFormat } from './contracts.js';
import { texturecraftEngineArtifact } from './engine-artifact.js';
import { texturecraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { textureTools } from './src/tools.js';

export * from './contracts.js';
export { texturecraftEngineArtifact, texturecraftManifest };
export const texturecraftRelease: CraftRelease = {
  ...texturecraftEngineArtifact, notices, versionOutput: 'build-suffix', sandbox: 'staging-only',
};
const commands = createCatalogs('texturecraft-cli', [catalog]).listingFor(texturecraftRelease.version);

export function texturecraftModule(options: { engine: DocumentEngine<TextureEdit, Record<string, never>, string, TextureFormat>; customEngine: boolean }): ModuleDefinition {
  return documentModule({
    definition: { manifest: texturecraftManifest, engine: { artifact: texturecraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: commands, hygiene: textureHygiene, tools: textureTools,
    source(source) {
      if (source.mime !== 'application/x-craft-project') throw new Refusal('invalid_input', 'Choose a TextureCraft project from the Library.');
    },
  });
}
