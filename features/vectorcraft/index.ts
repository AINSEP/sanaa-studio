import type { ModuleDefinition } from '@sanaa/contracts';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { vectorHygiene, type VectorEdit, type VectorInspect } from './contracts.js';
import { vectorcraftRelease } from './engine-artifact.js';
import { vectorcraftManifest } from './manifest.js';
import { vectorCatalog, vectorSource, vectorTools } from './src/tools.js';

export { vectorcraftRelease };

export function vectorcraftModule(options: { engine?: DocumentEngine<VectorEdit, VectorInspect, { text: string }>; customEngine?: boolean }): ModuleDefinition {
  return documentModule({
    definition: { manifest: vectorcraftManifest, engine: { artifact: vectorcraftRelease, custom: options.customEngine } },
    engine: options.engine, catalog: vectorCatalog, hygiene: vectorHygiene, source: vectorSource, tools: vectorTools,
  });
}
