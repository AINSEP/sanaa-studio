import { isNativeCraftAsset, pptxMime, Refusal, type CraftRelease, type ModuleDefinition, type ModuleAsset } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import catalog from './catalog/0.20.0.json' with { type: 'json' };
import { deckcraftEngineArtifact } from './engine-artifact.js';
import { deckcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { deckToolset } from './src/tools.js';
import { deckHygiene, type DeckEdit, type DeckFormat, type DeckInspection } from './contracts.js';

export { deckcraftEngineArtifact, deckcraftManifest };
export { deckTools } from './contracts.js';

export const deckcraftRelease: CraftRelease = { ...deckcraftEngineArtifact, notices, sandbox: 'staging-only' };

type DeckEngine = DocumentEngine<DeckEdit, undefined, DeckInspection, DeckFormat>;

function checkDeck(source: ModuleAsset) {
  if (source.mime === pptxMime || isNativeCraftAsset(source, 'deckcraft')) return;
  if (source.mime === 'application/x-craft-project' && source.provenance?.operation.startsWith('deck.')) return;
  throw new Refusal('invalid_input', 'Choose a Library PowerPoint or DeckCraft presentation.');
}

export function deckcraftModule(engine: DeckEngine, custom: boolean): ModuleDefinition {
  return documentModule({
    definition: { manifest: deckcraftManifest, engine: { artifact: deckcraftRelease, custom } },
    catalog: createCatalogs(catalog.engine, [catalog]).listingFor(catalog.version),
    hygiene: deckHygiene, source: checkDeck, engine, tools: deckToolset,
  });
}
