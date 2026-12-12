import { Refusal, type CraftRelease, type ModuleDefinition, type ModuleAsset } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import catalog from './catalog/0.26.0.json' with { type: 'json' };
import { effectcraftEngineArtifact } from './engine-artifact.js';
import { effectcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { effectTools } from './src/tools.js';
import { effectHygiene, type EffectEdit, type EffectFormat, type EffectInspection, type EffectRead } from './contracts.js';

export { catalog as effectcraftCatalog, effectcraftEngineArtifact, effectcraftManifest };

export const effectcraftRelease: CraftRelease = { ...effectcraftEngineArtifact, notices, sandbox: 'staging-only' };

type EffectEngine = DocumentEngine<EffectEdit, EffectRead, EffectInspection, EffectFormat>;

function checkVideo(source: ModuleAsset) {
  if (source.kind !== 'video') throw new Refusal('invalid_input', 'Choose a Library MP4, MOV or WebM video.');
}

export function effectcraftModule(engine: EffectEngine, custom: boolean): ModuleDefinition {
  return documentModule({
    definition: { manifest: effectcraftManifest, engine: { artifact: effectcraftRelease, custom } },
    catalog: createCatalogs(catalog.engine, [catalog]).listingFor(catalog.version),
    hygiene: effectHygiene, source: checkVideo, engine, tools: effectTools,
  });
}
