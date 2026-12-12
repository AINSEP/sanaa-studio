import { Refusal, rasterMime, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { lightHygiene, type LightFormat, type LightInspection } from './contracts.js';
import { lightcraftEngineArtifact } from './engine-artifact.js';
import { lightcraftManifest } from './manifest.js';
import catalog from './catalog/0.22.0.json' with { type: 'json' };
import notices from './release-notices.json' with { type: 'json' };
import { lightTools } from './src/tools.js';

export const lightcraftRelease: CraftRelease = { ...lightcraftEngineArtifact, notices, sandbox: 'staging-only' };
const catalogs = createCatalogs('lightcraft-cli', [catalog]);

export function lightcraftModule(options: {
  engine?: DocumentEngine<null, string, LightInspection, LightFormat>; customEngine?: boolean;
} = {}): ModuleDefinition {
  return documentModule({
    definition: { manifest: lightcraftManifest, engine: { artifact: lightcraftRelease, custom: options.customEngine } },
    engine: options.engine,
    catalog: catalogs.listingFor(lightcraftRelease.version),
    hygiene: lightHygiene,
    source({ mime }) {
      if (!rasterMime.safeParse(mime).success) throw new Refusal('invalid_input', 'Choose a PNG, JPEG or WebP image from the Library.');
    },
    tools: lightTools,
  });
}

export { lightcraftToolContracts } from './contracts.js';
export { lightcraftEngineArtifact } from './engine-artifact.js';
export { lightcraftManifest } from './manifest.js';
