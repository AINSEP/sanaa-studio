import { Refusal, type ModuleAsset, type ModuleServices } from '@sanaa/contracts';
import type { DocumentPlan } from '@sanaa/craft/document';
import type { CraftStep } from '@sanaa/craft/ports';
import type { PdfFormat, PdfJobInput } from '../../contracts.js';
import { documentCommands } from '../catalog.js';
import type { PdfEngine, PdfFiles } from '../ports.js';

/** The engine works on files, so bytes from the editor are staged as one for each call, then removed. */
export type Deps = { engine: PdfEngine; files: PdfFiles; services: ModuleServices };
type Job = { directory: string; source: ModuleAsset; signal: AbortSignal };

const placeholder = '00000000-0000-4000-8000-000000000001';
const previewDpi = 96;

async function staged<T>({ files, services }: Deps, bytes: Uint8Array, withSource: (directory: string, source: ModuleAsset) => Promise<T>) {
  const staging = await services.staging();
  try {
    const path = staging.directory + '/source.pdf';
    await files.write(path, bytes);
    const source: ModuleAsset = {
      assetId: placeholder, name: 'document.pdf', path, mime: 'application/pdf', kind: 'document', probe: {},
    };
    return await withSource(staging.directory, source);
  } finally {
    await staging.dispose();
  }
}

type Run = { format: PdfFormat; operation: string; steps: readonly CraftStep[] };

/** One engine run on the staged document; its first file is the result. */
async function produce({ engine, files }: Deps, { directory, source, signal }: Job, { format, operation, steps }: Run) {
  const plan: DocumentPlan<PdfJobInput, PdfFormat> = {
    id: placeholder, assetId: placeholder, operation, suffix: 'document', format, steps: [...steps], request: {},
    input: { documentCommands },
  };
  const readLinked = async (): Promise<never> => { throw new Refusal('invalid_input', 'An open document cannot use Library files.'); };
  const result = await engine.edit({ directory, sources: [source], plan, signal, progress: () => undefined, readLinked });
  const [file] = result.files;
  if (!file) throw new Error('PdfCraft saved nothing.');
  return { bytes: await files.read(file.path), texts: result.texts ?? [] };
}

type Edit = { bytes: Uint8Array; steps: readonly CraftStep[]; signal: AbortSignal };

/** Run catalog commands on a copy of the open document. */
export const editPdf = (deps: Deps, { bytes, steps, signal }: Edit) => staged(deps, bytes, (directory, source) =>
  produce(deps, { directory, source, signal }, { format: 'pdf', operation: 'pdf.run_command', steps }));

type Look = { bytes: Uint8Array; page: number; signal: AbortSignal };

/** The page count and a PNG picture of one page. */
export async function lookAtPdf(deps: Deps, { bytes, page, signal }: Look) {
  const { pages } = await staged(deps, bytes, (directory, source) =>
    deps.engine.inspect({ directory, sources: [source], input: source.assetId, signal }));
  if (page > pages) throw new Refusal('invalid_input', 'The document has ' + pages + ' pages.');
  const step = { command: 'export.image', params: { format: 'png', dpi: previewDpi, pages: [page] } };
  const picture = await staged(deps, bytes, (directory, source) =>
    produce(deps, { directory, source, signal }, { format: 'png', operation: 'pdf.export', steps: [step] }));
  return { pages, page, preview: picture.bytes };
}
