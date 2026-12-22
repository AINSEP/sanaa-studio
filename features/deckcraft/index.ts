import { isNativeCraftAsset, pptxMime, Refusal, type CraftRelease, type ModuleDefinition, type ModuleAsset } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import catalog from './catalog/0.20.0.json' with { type: 'json' };
import { deckcraftEditor } from './editor.js';
import { deckcraftEngineArtifact } from './engine-artifact.js';
import { deckcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { deckToolset } from './src/tools.js';
import { deckHygiene, type DeckEdit, type DeckFormat, type DeckInspection } from './contracts.js';

export { deckcraftEditor, deckcraftEngineArtifact, deckcraftManifest };
export { deckTools } from './contracts.js';

export const deckcraftRelease: CraftRelease = { ...deckcraftEngineArtifact, notices, sandbox: 'staging-only' };

type DeckEngine = DocumentEngine<DeckEdit, undefined, DeckInspection, DeckFormat>;

function checkDeck(source: ModuleAsset) {
  if (source.mime === pptxMime || isNativeCraftAsset(source, 'deckcraft')) return;
  if (source.mime === 'application/x-craft-project' && source.provenance?.operation.startsWith('deck.')) return;
  throw new Refusal('invalid_input', 'Choose a Library PowerPoint or DeckCraft presentation.');
}

export function deckcraftModule(engine: DeckEngine, custom: boolean, access?: DocumentAccess): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: deckcraftManifest, editor: deckcraftEditor,
      engine: { artifact: deckcraftRelease, files: deckcraftEditor.files, custom },
    },
    catalog: createCatalogs(catalog.engine, [catalog]).listingFor(catalog.version),
    hygiene: deckHygiene, source: checkDeck, engine, tools: deckToolset,
  });
  return withDocumentTools(jobs, {
    moduleId: 'deckcraft', version: deckcraftRelease.version, label: 'DeckCraft', namespace: 'deck', noun: 'presentation',
    accepts: 'a PowerPoint or DeckCraft presentation',
    documentName(asset) {
      checkDeck(asset);
      return stem(asset.name) + (asset.mime === pptxMime ? '.pptx' : '.deckcraft');
    },
    example: { command: 'slide.new', params: { title: 'Next steps' } },
    saveNote: 'A PowerPoint file stays a PowerPoint file.',
  }, access);
}
