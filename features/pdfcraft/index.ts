import { Refusal, type CraftRelease, type ModuleAsset, type ModuleDefinition } from '@sanaa/contracts';
import { documentModule, type SourceUse } from '@sanaa/craft/document';
import { withDocumentTools, type DocumentAccess } from '@sanaa/craft/document-tools';
import { stem } from '@sanaa/craft/editor';
import { pdfHygiene } from './contracts.js';
import { pdfcraftEditor } from './editor.js';
import { pdfcraftEngineArtifact } from './engine-artifact.js';
import { pdfcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { pdfCatalogs } from './src/catalog.js';
import { pdfEditorActions } from './src/editor-actions.js';
import type { PdfEngine } from './src/ports.js';
import { pdfTools } from './src/tools.js';

export const pdfcraftRelease: CraftRelease = { ...pdfcraftEngineArtifact, notices, sandbox: 'staging-only' };

const pictureMimes = new Set<ModuleAsset['mime']>(['image/png', 'image/jpeg', 'image/gif']);

function checkPdf({ mime }: ModuleAsset) {
  if (mime !== 'application/pdf') throw new Refusal('invalid_input', 'Choose a PDF from the Library.');
}

function checkSource(asset: ModuleAsset, { operation }: SourceUse) {
  if (operation !== 'pdf.from_images') return checkPdf(asset);
  const { mime, name } = asset;
  if (pictureMimes.has(mime)) return;
  throw new Refusal('invalid_input', 'PdfCraft makes pages from PNG, JPEG or GIF pictures. "' + name + '" is ' + mime + '; export it as PNG or JPEG first.');
}

type Options = { engine?: PdfEngine; customEngine?: boolean; access?: DocumentAccess };

export function pdfcraftModule(options: Options = {}): ModuleDefinition {
  const jobs = documentModule({
    definition: {
      manifest: pdfcraftManifest, editor: pdfcraftEditor,
      engine: { artifact: pdfcraftRelease, files: pdfcraftEditor.files, custom: options.customEngine },
    },
    engine: options.engine,
    catalog: pdfCatalogs.listingFor(pdfcraftRelease.version),
    hygiene: pdfHygiene,
    source: checkSource,
    tools: pdfTools,
  });
  return withDocumentTools(jobs, {
    moduleId: 'pdfcraft', version: pdfcraftRelease.version, label: 'PdfCraft', namespace: 'pdf', noun: 'PDF', accepts: 'a PDF',
    documentName(asset) {
      checkPdf(asset);
      return stem(asset.name) + '.pdf';
    },
    example: { command: 'file.properties', params: {} },
    editHint: 'Leave out doc in params, and do not recognize text here: that is pdf.ocr.',
    engine: options.engine && pdfEditorActions(options.engine),
    paged: true, extension: 'pdf',
    closedTools: 'pdf.look, which works without the editor (pdf.inspect for its page count and properties)',
    searchWords: { look: ['current page', 'read open pdf'], edit: ['rotate page', 'delete page'] },
  }, options.access);
}

export { pdfcraftEditor } from './editor.js';
export { pdfcraftEngineArtifact } from './engine-artifact.js';
export { pdfcraftManifest } from './manifest.js';
export * from './contracts.js';
