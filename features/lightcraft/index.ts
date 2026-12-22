import { Refusal, rasterMime, type CraftRelease, type ModuleAsset, type ModuleDefinition } from '@sanaa/contracts';
import { createCatalogs } from '@sanaa/craft/catalog';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import { lightHygiene, type LightFormat, type LightInspection } from './contracts.js';
import { lightcraftEditor } from './editor.js';
import { lightcraftEngineArtifact } from './engine-artifact.js';
import { lightcraftManifest } from './manifest.js';
import catalog from './catalog/0.23.0.json' with { type: 'json' };
import notices from './release-notices.json' with { type: 'json' };
import { lightTools } from './src/tools.js';

export const lightcraftRelease: CraftRelease = { ...lightcraftEngineArtifact, notices, sandbox: 'staging-only' };
const catalogs = createCatalogs('lightcraft-cli', [catalog]);

const extensions = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/avif': '.avif' } as const;

function checkPhoto({ mime }: ModuleAsset) {
  const parsed = rasterMime.safeParse(mime);
  if (!parsed.success) throw new Refusal('invalid_input', 'Choose a PNG, JPEG, WebP or AVIF image from the Library.');
  return extensions[parsed.data];
}

export function lightcraftModule(options: {
  engine?: DocumentEngine<null, string, LightInspection, LightFormat>; customEngine?: boolean; access?: DocumentAccess;
} = {}): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: lightcraftManifest, editor: lightcraftEditor,
      engine: { artifact: lightcraftRelease, files: lightcraftEditor.files, custom: options.customEngine },
    },
    engine: options.engine,
    catalog: catalogs.listingFor(lightcraftRelease.version),
    hygiene: lightHygiene,
    source(asset) { checkPhoto(asset); },
    tools: lightTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'lightcraft', version: lightcraftRelease.version, label: 'LightCraft', namespace: 'light', noun: 'photo',
    accepts: 'a PNG, JPEG, WebP or AVIF image',
    documentName: asset => stem(asset.name) + checkPhoto(asset),
    example: { command: 'develop.set', params: { control: 'light.exposure', value: 0.5 } },
    saveNote: 'It saves the developed picture: a PNG, JPEG or WebP keeps its format and anything else becomes a PNG. LightCraft keeps the edits in its own library, so a picture opened again shows them; develop.reset gives the original look back.',
  }, options.access);
}

export { lightcraftToolContracts } from './contracts.js';
export { lightcraftEngineArtifact } from './engine-artifact.js';
export { lightcraftManifest } from './manifest.js';
export { lightcraftEditor } from './editor.js';
