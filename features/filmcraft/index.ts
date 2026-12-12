import type { CraftRelease, ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import catalog from './catalog/0.21.1.json' with { type: 'json' };
import { filmHygiene, type FilmInput, type FilmInspection, type FilmFormat } from './contracts.js';
import notices from './release-notices.json' with { type: 'json' };
import { filmcraftEngineArtifact } from './engine-artifact.js';
import { filmcraftManifest } from './manifest.js';
import { filmTools } from './src/tools.js';

export { filmcraftEngineArtifact } from './engine-artifact.js';
export { filmcraftManifest } from './manifest.js';
export * from './contracts.js';

export const filmcraftRelease: CraftRelease = { ...filmcraftEngineArtifact, notices, sandbox: 'staging-only' };

export function filmcraftModule(options: { engine?: DocumentEngine<FilmInput, undefined, FilmInspection, FilmFormat>; customEngine?: boolean } = {}): ModuleDefinition {
  return documentModule({ definition: { manifest: filmcraftManifest, engine: { artifact: filmcraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: createCatalogs('filmcraft-cli', [catalog]).listingFor(filmcraftRelease.version), hygiene: filmHygiene, tools: filmTools });
}
