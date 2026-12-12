import { engineArtifact, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { designcraftEngineArtifact } from './engine-artifact.js';
import { designcraftManifest } from './manifest.js';
import { designHygiene, designSourceExtension, type DesignCraftEdit, type DesignCraftFormat, type DesignCraftInspect } from './contracts.js';
import catalog from './catalog/0.22.0.json' with { type: 'json' };
import notices from './release-notices.json' with { type: 'json' };
import { designTools } from './src/tools.js';

export { designcraftEngineArtifact } from './engine-artifact.js';
export { designcraftManifest } from './manifest.js';
export { designToolContracts } from './contracts.js';

export const designcraftRelease: CraftRelease = { ...engineArtifact.parse({ ...designcraftEngineArtifact, sandbox: 'staging-only' }), notices };
const catalogs = createCatalogs(catalog.engine, [catalog]);

export function designcraftModule(options: { engine?: DocumentEngine<DesignCraftEdit, DesignCraftInspect, { assetId: string; text: string }, DesignCraftFormat>; customEngine?: boolean } = {}): ModuleDefinition {
  return documentModule({
    definition: { manifest: designcraftManifest, engine: { artifact: designcraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: catalogs.listingFor(designcraftRelease.version), hygiene: designHygiene,
    source: designSourceExtension, tools: designTools,
  });
}
