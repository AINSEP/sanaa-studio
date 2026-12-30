import { isNativeCraftAsset, pptxMime, Refusal, type CraftRelease, type ModuleDefinition, type ModuleAsset } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import catalog from './catalog/0.20.0.json' with { type: 'json' };
import unavailable from './catalog/0.20.0.unavailable.json' with { type: 'json' };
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

const pictureMimes = new Set<ModuleAsset['mime']>(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

/** The first source is the presentation; a second one is a picture to put on a slide. */
function checkSource(source: ModuleAsset, { index }: { index: number }) {
  if (index === 0) return checkDeck(source);
  if (pictureMimes.has(source.mime)) return;
  throw new Refusal('invalid_input', 'DeckCraft puts PNG, JPEG, WebP or GIF pictures on a slide. "' + source.name + '" is ' + source.mime
    + '; export it as PNG or JPEG first.');
}

function checkDeck(source: ModuleAsset) {
  if (source.mime === pptxMime || isNativeCraftAsset(source, 'deckcraft')) return;
  if (source.mime === 'application/x-craft-project' && source.provenance?.operation.startsWith('deck.')) return;
  throw new Refusal('invalid_input', 'Choose a Library PowerPoint or DeckCraft presentation.');
}

/** The Library pictures DeckCraft puts on a slide. It takes an SVG too, but draws an empty box for it (0.20.0). */
const pictures: Partial<Record<ModuleAsset['mime'], string>> = { 'image/png': '.png', 'image/jpeg': '.jpg' };

function documentName(asset: ModuleAsset) {
  const picture = pictures[asset.mime];
  if (!picture) checkDeck(asset);
  return stem(asset.name) + (picture ?? (asset.mime === pptxMime ? '.pptx' : '.deckcraft'));
}

export function deckcraftModule(engine: DeckEngine, custom: boolean, access?: DocumentAccess): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: deckcraftManifest, editor: deckcraftEditor,
      engine: { artifact: deckcraftRelease, files: deckcraftEditor.files, custom },
    },
    catalog: createCatalogs(catalog.engine, [catalog], { unavailable: [unavailable] }).listingFor(catalog.version),
    hygiene: deckHygiene, source: checkSource, engine, tools: deckToolset,
  });
  return withDocumentTools(jobs, {
    moduleId: 'deckcraft', version: deckcraftRelease.version, label: 'DeckCraft', namespace: 'deck', noun: 'presentation',
    accepts: 'a PowerPoint or DeckCraft presentation, or a PNG or JPEG picture, which goes onto the current slide,',
    documentName,
    adds: asset => asset.mime in pictures,
    example: { command: 'slide.new', params: { title: 'Next steps' } },
    saveNote: 'A PowerPoint file stays a PowerPoint file.',
  }, access);
}
