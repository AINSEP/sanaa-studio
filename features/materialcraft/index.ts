import type { ModuleDefinition } from '@sanaa/contracts';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { materialHygiene, type MaterialEdit, type MaterialInspect } from './contracts.js';
import { materialcraftRelease } from './engine-artifact.js';
import { materialcraftManifest } from './manifest.js';
import { materialCatalog, materialSource, materialTools } from './src/tools.js';

export { materialcraftRelease };

export function materialcraftModule(options: { engine?: DocumentEngine<MaterialEdit, MaterialInspect, { text: string }>; customEngine?: boolean }): ModuleDefinition {
  return documentModule({
    definition: { manifest: materialcraftManifest, engine: { artifact: materialcraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: materialCatalog, hygiene: materialHygiene, source: materialSource, tools: materialTools,
  });
}
