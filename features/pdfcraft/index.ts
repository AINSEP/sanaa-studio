import { Refusal, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { pdfHygiene, type PdfFormat, type PdfInspection, type PdfJobInput } from './contracts.js';
import { pdfcraftEditor } from './editor.js';
import { pdfcraftEngineArtifact } from './engine-artifact.js';
import { pdfcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { pdfCatalogs } from './src/catalog.js';
import { pdfTools } from './src/tools.js';

export const pdfcraftRelease: CraftRelease = { ...pdfcraftEngineArtifact, notices, sandbox: 'staging-only' };

export function pdfcraftModule(options: {
  engine?: DocumentEngine<PdfJobInput, string, PdfInspection, PdfFormat>; customEngine?: boolean;
} = {}): ModuleDefinition {
  return documentModule({
    definition: {
      manifest: pdfcraftManifest, editor: pdfcraftEditor,
      engine: { artifact: pdfcraftRelease, files: pdfcraftEditor.files, custom: options.customEngine },
    },
    engine: options.engine,
    catalog: pdfCatalogs.listingFor(pdfcraftRelease.version),
    hygiene: pdfHygiene,
    source({ mime }) {
      if (mime !== 'application/pdf') throw new Refusal('invalid_input', 'Choose a PDF from the Library.');
    },
    tools: pdfTools,
  });
}

export { pdfcraftEditor } from './editor.js';
export { pdfcraftEngineArtifact } from './engine-artifact.js';
export { pdfcraftManifest } from './manifest.js';
export * from './contracts.js';
