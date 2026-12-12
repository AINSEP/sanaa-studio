import { engineArtifact, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { figcraftEngineArtifact } from './engine-artifact.js';
import { figcraftManifest } from './manifest.js';
import { figHygiene, figSourceExtension, type FigCraftEdit, type FigCraftFormat, type FigCraftInspect } from './contracts.js';
import catalog from './catalog/0.20.0.json' with { type: 'json' };
import notices from './release-notices.json' with { type: 'json' };
import { figTools } from './src/tools.js';

export { figcraftEngineArtifact } from './engine-artifact.js';
export { figcraftManifest } from './manifest.js';
export { figcraftToolContracts } from './contracts.js';

export const figcraftRelease: CraftRelease = { ...engineArtifact.parse({ ...figcraftEngineArtifact, sandbox: 'staging-only' }), notices };
const catalogs = createCatalogs(catalog.engine, [catalog]);

export function figcraftModule(options: { engine?: DocumentEngine<FigCraftEdit, FigCraftInspect, { assetId: string; text: string }, FigCraftFormat>; customEngine?: boolean } = {}): ModuleDefinition {
  return documentModule({
    definition: { manifest: figcraftManifest, engine: { artifact: figcraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: catalogs.listingFor(figcraftRelease.version), hygiene: figHygiene,
    source: figSourceExtension, tools: figTools,
  });
}
