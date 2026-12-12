import type { CraftRelease, ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import catalog from './catalog/0.3.0.json' with { type: 'json' };
import { animHygiene, type AnimationInput, type AnimationInspection, type AnimationFormat } from './contracts.js';
import notices from './release-notices.json' with { type: 'json' };
import { anicraftEngineArtifact } from './engine-artifact.js';
import { anicraftManifest } from './manifest.js';
import { animationTools } from './src/tools.js';

export { anicraftEngineArtifact } from './engine-artifact.js';
export { anicraftManifest } from './manifest.js';

export const anicraftRelease: CraftRelease = { ...anicraftEngineArtifact, notices, sandbox: 'staging-only' };

export function anicraftModule(options: { engine?: DocumentEngine<AnimationInput, undefined, AnimationInspection, AnimationFormat>; customEngine?: boolean } = {}): ModuleDefinition {
  return documentModule({ definition: { manifest: anicraftManifest, engine: { artifact: anicraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: createCatalogs('anicraft-cli', [catalog]).listingFor(anicraftRelease.version), hygiene: animHygiene, tools: animationTools });
}
