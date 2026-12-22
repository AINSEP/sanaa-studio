import { Refusal, type CraftRelease, type LiveEditors, type ModuleActivation, type ModuleAsset, type ModuleContribution, type ModuleDefinition } from '@sanaa/contracts';
import { documentModule, type DocumentEngine } from '@sanaa/craft/document';
import { pdfHygiene, type PdfFormat, type PdfInspection, type PdfJobInput } from './contracts.js';
import type { SourceUse } from '@sanaa/craft/document';
import { pdfcraftEditor } from './editor.js';
import { pdfcraftEngineArtifact } from './engine-artifact.js';
import { pdfcraftManifest } from './manifest.js';
import notices from './release-notices.json' with { type: 'json' };
import { pdfCatalogs } from './src/catalog.js';
import { documentTools } from './src/documents/tools.js';
import type { PdfEngine, PdfFiles } from './src/ports.js';
import { pdfTools } from './src/tools.js';

export const pdfcraftRelease: CraftRelease = { ...pdfcraftEngineArtifact, notices, sandbox: 'staging-only' };

/** The document tools stay registered so the module always matches its manifest. */
const noEditors: LiveEditors = {
  connect: async () => { throw new Refusal('unavailable', 'The PdfCraft editor page cannot be reached from this Studio.'); },
};
const noFiles: PdfFiles = {
  read: async () => { throw new Refusal('unavailable', 'PdfCraft cannot read Library files in this Studio.'); },
  write: async () => { throw new Refusal('unavailable', 'PdfCraft cannot stage files in this Studio.'); },
};

const pictureMimes = new Set<ModuleAsset['mime']>(['image/png', 'image/jpeg', 'image/gif']);

function checkSource({ mime, name }: ModuleAsset, { operation }: SourceUse) {
  if (operation !== 'pdf.from_images') {
    if (mime !== 'application/pdf') throw new Refusal('invalid_input', 'Choose a PDF from the Library.');
    return;
  }
  if (pictureMimes.has(mime)) return;
  throw new Refusal('invalid_input', 'PdfCraft makes pages from PNG, JPEG or GIF pictures. "' + name + '" is ' + mime + '; export it as PNG or JPEG first.');
}

type Options = { engine?: PdfEngine; editors?: LiveEditors; customEngine?: boolean };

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
  return { ...jobs, contribute: activation => withDocumentTools(jobs, options, activation) };
}

/** The job tools, plus the ones that work on the PDF open in the editor. */
function withDocumentTools(jobs: ModuleDefinition, { engine, editors = noEditors }: Options, activation: ModuleActivation) {
  // The job module contributes at once, never as a promise.
  const contribution = jobs.contribute(activation) as ModuleContribution;
  // The job contribution has already refused a module without an engine.
  const documents = documentTools({
    engine: engine!, files: engine!.files ?? noFiles, editors, services: activation.services, signal: activation.signal,
    version: pdfcraftRelease.version,
  });
  return {
    ...contribution, tools: [...contribution.tools, ...documents.tools], derived: { ...contribution.derived, ...documents.derived },
  };
}

export { pdfcraftEditor } from './editor.js';
export { pdfcraftEngineArtifact } from './engine-artifact.js';
export { pdfcraftManifest } from './manifest.js';
export * from './contracts.js';
