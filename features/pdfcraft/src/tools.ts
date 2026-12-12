import { defineTool, exampleId, Refusal, type Contributor } from '@sanaa/contracts';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import type { z } from 'zod';
import { anyCommandInput, compressInput, exportInput, inspectInput, mergeInput, ocrInput, splitInput,
  type PdfFormat, type PdfInspection, type PdfJobInput } from '../contracts.js';
import { documentCommands } from './catalog.js';

const target = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
const second = '00000000-0000-4000-8000-000000000003';
const jobNotes = 'Saves new Library files. Follow the returned job with pdf.job.get.';
type Runtime = DocumentRuntime<PdfJobInput, string, PdfInspection, PdfFormat>;
type Plan = DocumentPlan<PdfJobInput, PdfFormat>;
type Target = Pick<Plan, 'id' | 'assetId' | 'stripMetadata'>;

export function pdfTools(runtime: Runtime): Contributor {
  const tools = [
    defineTool({ id: 'pdf.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId },
      description: 'Read basic properties of a Library PDF.',
      run: ({ assetId }, context) => runtime.inspect({ assetIds: [assetId], input: assetId }, context) }),
    ...documentTools(runtime),
    ...moreTools(runtime),
    ...runtime.jobTools(),
    ...runtime.catalogTools(),
  ];
  return { tools, derived: toolRisks(tools) };
}

function documentTools(runtime: Runtime) {
  return [
    defineTool({ id: 'pdf.merge', risk: 'write', approval: 'agent', approvalLabel: 'Merge PDF files',
      input: mergeInput, example: { id: target.id, sources: [{ assetId: exampleId }, { assetId: second }] },
      description: 'Combine Library PDFs in order, optionally selecting a page range from each.',
      usageNotes: jobNotes, run: (input, context) => runtime.queue(mergePlan(input), context) }),
    defineTool({ id: 'pdf.split', risk: 'write', approval: 'agent', approvalLabel: 'Split a PDF',
      input: splitInput, example: { ...target, every: 2 }, description: 'Split a Library PDF by page count, starting pages, bookmarks or file size.',
      usageNotes: jobNotes, run: ({ id, assetId, stripMetadata, ...params }, context) =>
        runtime.queue(plan({ id, assetId, stripMetadata }, 'split', { command: 'page.split', params }), context) }),
    defineTool({ id: 'pdf.compress', risk: 'write', approval: 'agent', approvalLabel: 'Compress a PDF',
      input: compressInput, example: target, description: 'Save a smaller copy of a Library PDF when compression reduces its size.',
      usageNotes: jobNotes, run: (input, context) =>
        runtime.queue(plan(input, 'compress', { command: 'optimize.reduce', params: {} }), context) }),
  ];
}

function moreTools(runtime: Runtime) {
  return [
    defineTool({ id: 'pdf.export', risk: 'write', approval: 'agent', approvalLabel: 'Export PDF pages',
      input: exportInput, example: { ...target, format: 'png', pages: [1] }, description: 'Export Library PDF pages as PNG or JPEG images.',
      usageNotes: jobNotes, run: (input, context) => runtime.queue(exportPlan(input), context) }),
    defineTool({ id: 'pdf.ocr', risk: 'write', approval: 'agent', approvalLabel: 'Recognize text in a PDF',
      input: ocrInput, example: target, description: 'Create a searchable PDF using macOS Vision when supported. Currently unavailable with this PdfCraft release.',
      run: () => { throw new Refusal('unavailable', 'This PdfCraft release cannot import macOS Vision results into a searchable PDF.'); } }),
    defineTool({ id: 'pdf.run_command', risk: 'write', approval: 'agent', approvalLabel: 'Run a PdfCraft command',
      input: anyCommandInput, example: { ...target, steps: [{ command: 'file.properties', params: {} }] },
      description: 'Run PdfCraft catalog commands in order and save the staged document as a new Library PDF.',
      usageNotes: jobNotes + ' Use pdf.describe_command for parameters. Omit doc to use the staged PDF. Only the exact text key accepts literal paths or links.',
      run: ({ id, assetId, steps, stripMetadata }, context) => runtime.queue({
        id, assetId, operation: 'pdf.run_command', suffix: 'pdfcraft', format: 'pdf', steps, request: { steps }, input: { documentCommands }, stripMetadata,
      }, context) }),
  ];
}

function plan(target: Target, action: string, step: Plan['steps'][number]): Plan {
  return { ...target, operation: 'pdf.' + action, suffix: action, format: 'pdf', steps: [step], request: step.params, input: {} };
}

function mergePlan({ id, sources, field_conflicts = 'rename', stripMetadata }: z.output<typeof mergeInput>): Plan {
  const [first] = sources;
  if (!first) throw new Refusal('invalid_input', 'Choose at least two Library PDFs.');
  const params = { pages: sources.map(source => source.pages?.replaceAll(' ', '') ?? null), field_conflicts };
  return { ...plan({ id, assetId: first.assetId, stripMetadata }, 'merge', { command: 'page.combine', params }),
    sourceIds: sources.map(source => source.assetId) };
}

function exportPlan({ id, assetId, format, dpi = 150, quality, pages, stripMetadata }: z.output<typeof exportInput>): Plan {
  if (format === 'tiff') throw new Refusal('invalid_input', 'The Library cannot store TIFF images. Choose PNG or JPEG.');
  const params = { format, dpi, ...(format === 'jpeg' ? { quality: quality ?? 85 } : {}), ...(pages ? { pages } : {}) };
  return { ...plan({ id, assetId, stripMetadata }, 'export', { command: 'export.image', params }), format };
}
