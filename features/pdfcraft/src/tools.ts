import { defineTool, exampleId, Refusal, type Contributor } from '@sanaa/contracts';
import type { DocumentPlan, DocumentRuntime } from '@sanaa/craft/document';
import { toolRisks } from '@sanaa/craft/job';
import type { z } from 'zod';
import { anyCommandInput, compressInput, exportInput, fromImagesInput, inspectInput, lookInput, mergeInput, ocrInput, requestedPage, splitInput,
  type PdfFormat, type PdfInspection, type PdfJobInput, type PdfRead } from '../contracts.js';
import { documentCommands } from './catalog.js';

const target = { assetId: exampleId, id: '00000000-0000-4000-8000-000000000002' };
const second = '00000000-0000-4000-8000-000000000003';
const jobNotes = 'Saves new Library files. Follow the returned job with pdf.job.get.';
type Runtime = DocumentRuntime<PdfJobInput, PdfRead, PdfInspection, PdfFormat>;
type Plan = DocumentPlan<PdfJobInput, PdfFormat>;
type Target = Pick<Plan, 'id' | 'assetId' | 'stripMetadata'>;

export function pdfTools(runtime: Runtime): Contributor {
  const tools = [
    defineTool({ id: 'pdf.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId },
      description: 'Read structural metadata of a Library PDF without modifying it.\nUse when: Checking page count, encryption, editability, MIME type, or PDF version before splitting, merging, compressing, or exporting pages.\nDon\'t use when: Seeing what a page looks like (use pdf.look instead), polling a PdfCraft edit job (use pdf.job.get instead) or searching available PdfCraft commands (use pdf.list_commands instead).\nArguments: assetId (UUID of an existing Library PDF asset).\nReturns: PdfInspection object with assetId, mime, pages (integer count), editable (boolean), encrypted (boolean), and version (PDF version string).\nSide effects: None; read-only inspection that leaves the Library PDF unchanged.\nFails when: invalid_input if assetId is not a UUID or the asset is not a PDF; not_found if assetId is missing from the Library; busy if 2 PdfCraft inspections are already running; unavailable if PdfCraft is not ready or the module was removed.\nExample requests: "how many pages are in this PDF?"; "check if this PDF is encrypted or editable".',
      keywords: ['inspect pdf', 'pdf page count', 'check pdf properties', 'pdf metadata'],
      run: ({ assetId }, context) => runtime.inspect({ assetIds: [assetId], input: assetId }, context) }),
    ...pictureTools(runtime),
    ...documentTools(runtime),
    ...moreTools(runtime),
    ...runtime.jobTools(),
    ...runtime.catalogTools(),
  ];
  return { tools, derived: toolRisks(tools) };
}

function pictureTools(runtime: Runtime) {
  return [
    defineTool({ id: 'pdf.look', risk: 'read', input: lookInput, example: { assetId: exampleId },
      description: 'See one page of a Library PDF as a picture. Works without the PdfCraft editor.\nUse when: Checking what a page of a Library PDF looks like, for example the result of a PdfCraft job.\nDon\'t use when: Looking at the PDF open in the PdfCraft editor with its unsaved edits (use pdf.document.look instead), reading the page count or encryption (use pdf.inspect instead) or saving pages as Library images (use pdf.export instead).\nArguments: assetId (UUID of a Library PDF), optional page (1-based, default 1), optional maxSize (64 to 1568 pixels on the longer side, default 1024).\nReturns: A PNG image of the page.\nSide effects: None; nothing is saved to the Library.\nFails when: invalid_input if the asset is not a PDF, the page does not exist, or the PDF needs a password; not_found if assetId is missing; busy if 2 PdfCraft inspections are already running; unavailable if PdfCraft is not ready or the module was removed.\nExample requests: "show me page 2 of this PDF"; "check that the PDF looks right".',
      keywords: ['see pdf page', 'preview pdf', 'view page picture', 'check pdf result'],
      run: async (input, context) => {
        const { png } = await runtime.inspect({ assetIds: [input.assetId], input }, context);
        if (!png) throw new Error('PdfCraft returned no page picture.');
        return { content: [{ type: 'image', mimeType: 'image/png', data: png }] };
      } }),
    defineTool({ id: 'pdf.from_images', risk: 'write', input: fromImagesInput,
      example: { id: target.id, assetIds: [exampleId, second] },
      description: 'Queue a PdfCraft job that makes one new Library PDF from Library pictures, one page per picture in the order given.\nUse when: Turning a photo, scan, poster or a set of pictures into a PDF, with pages shaped like the pictures or all of one paper size.\nDon\'t use when: Joining existing PDFs (use pdf.merge instead) or turning PDF pages into pictures (use pdf.export instead).\nArguments: id (fresh UUID distinct from the pictures), assetIds (1 to 64 Library PNG, JPEG or GIF pictures in page order), optional pageSize ("a3", "a4", "a5", "letter" or "legal", portrait) or optional width and height together in points (72 per inch), optional stripMetadata (boolean). Without a size each page has its own picture\'s proportions and resolution (one point per pixel for a picture that records none). With a size every page has that size and the picture is fitted and centred on it, proportions kept.\nReturns: Queued DocumentJob with id, assetId (the first picture), operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with pdf.job.get.\nSide effects: Queues an asynchronous job that saves one new Library PDF; the pictures are unchanged.\nFails when: invalid_input if a source is not a PNG, JPEG or GIF picture, there are no pictures or more than 64, id equals a picture, pageSize comes with width or height, or only one of width and height is given; not_found if a picture is missing; conflict if id was already used for a different job; busy if 8 PdfCraft jobs are active; unavailable if PdfCraft is unavailable or removed.\nExample requests: "make a PDF from this poster"; "put these three photos into one A4 PDF".',
      keywords: ['images to pdf', 'picture to pdf', 'photo to pdf', 'make pdf from images', 'create pdf'],
      usageNotes: jobNotes, run: (input, context) => {
        const { id, assetIds, stripMetadata, ...request } = input;
        return runtime.queue({ id, assetId: assetIds[0]!, sourceIds: assetIds, operation: 'pdf.from_images', suffix: 'pages',
          format: 'pdf', steps: [], request, input: { page: requestedPage(input) }, stripMetadata }, context);
      } }),
  ];
}

function documentTools(runtime: Runtime) {
  return [
    defineTool({ id: 'pdf.merge', risk: 'write',
      input: mergeInput, example: { id: target.id, sources: [{ assetId: exampleId }, { assetId: second }] },
      description: 'Queue a PdfCraft job that combines two or more Library PDFs in order into one new Library PDF.\nUse when: Joining multiple PDFs together, optionally picking specific page ranges from each source and resolving form field name conflicts.\nDon\'t use when: Making a PDF from pictures (use pdf.from_images instead), splitting one PDF into multiple files (use pdf.split instead), shrinking file size (use pdf.compress instead), or exporting pages as images (use pdf.export instead).\nArguments: id (fresh UUID distinct from all source assetIds), sources (array of at least 2 objects with assetId UUID and optional pages range string like "1-3, 5"), optional field_conflicts ("rename" or "merge", default "rename"), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with pdf.job.get.\nSide effects: Queues an asynchronous job that creates one new merged Library PDF and never modifies source PDFs.\nFails when: invalid_input if fewer than 2 sources are provided, a pages range is invalid, id matches a source assetId, or a source is not a PDF; not_found if any source assetId is missing; conflict if id was already used for a different job; busy if 8 PdfCraft jobs are active; unavailable if PdfCraft is unavailable or removed.\nExample requests: "combine these two PDFs into one document"; "merge pages 1 to 3 of the first PDF with the second PDF".',
      keywords: ['merge pdf', 'combine pdfs', 'join pdf files', 'concat pdf'],
      usageNotes: jobNotes, run: (input, context) => runtime.queue(mergePlan(input), context) }),
    defineTool({ id: 'pdf.split', risk: 'write',
      input: splitInput, example: { ...target, every: 2 },
      description: 'Queue a PdfCraft job that splits one Library PDF into multiple new Library PDFs.\nUse when: Breaking a PDF into smaller documents every N pages, before specific page numbers, at bookmarks, or by maximum file size in MB.\nDon\'t use when: Combining multiple PDFs (use pdf.merge instead), rendering pages to PNG/JPEG images (use pdf.export instead), or checking page count first (use pdf.inspect instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library PDF), optional stripMetadata (boolean), and exactly one split mode: every (positive integer page count), before (non-empty array of positive page numbers), bookmarks (true), or max_mb (positive number).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with pdf.job.get to obtain all output asset IDs in resultAssetIds.\nSide effects: Queues an asynchronous job that saves 1 to 64 new Library PDFs and never modifies the source PDF.\nFails when: invalid_input if zero or multiple split modes are provided, page/size values are invalid, id equals assetId, or source is not a PDF; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 PdfCraft jobs are active; unavailable if PdfCraft is unavailable or removed.\nExample requests: "split this PDF every 2 pages"; "separate this PDF at its bookmarks".',
      keywords: ['split pdf', 'extract pdf pages', 'break up pdf', 'divide pdf'],
      usageNotes: jobNotes, run: ({ id, assetId, stripMetadata, ...params }, context) =>
        runtime.queue(plan({ id, assetId, stripMetadata }, 'split', { command: 'page.split', params }), context) }),
    defineTool({ id: 'pdf.compress', risk: 'write',
      input: compressInput, example: target,
      description: 'Queue a PdfCraft job that optimizes and compresses a Library PDF into a smaller copy.\nUse when: Reducing the file size of a Library PDF without splitting or rasterizing it.\nDon\'t use when: Breaking a large PDF into smaller chunks by MB (use pdf.split with max_mb instead) or converting pages to JPEG/PNG images (use pdf.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library PDF), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with pdf.job.get.\nSide effects: Queues an asynchronous job that creates a new optimized Library PDF without modifying the source PDF.\nFails when: invalid_input if id equals assetId, IDs are not UUIDs, or source is not a PDF; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 PdfCraft jobs are active; unavailable if PdfCraft is unavailable or removed.\nExample requests: "make this PDF file smaller"; "compress my PDF for sharing".',
      keywords: ['compress pdf', 'shrink pdf size', 'optimize pdf', 'reduce pdf file'],
      usageNotes: jobNotes, run: (input, context) =>
        runtime.queue(plan(input, 'compress', { command: 'optimize.reduce', params: {} }), context) }),
  ];
}

function moreTools(runtime: Runtime) {
  return [
    defineTool({ id: 'pdf.export', risk: 'write',
      input: exportInput, example: { ...target, format: 'png', pages: [1] },
      description: 'Queue a PdfCraft job that renders Library PDF pages as new PNG or JPEG Library images.\nUse when: Converting all or selected pages of a PDF into raster images at a chosen DPI and optional JPEG quality.\nDon\'t use when: Only looking at a page without saving anything (use pdf.look instead), splitting a PDF into smaller PDF documents (use pdf.split instead) or converting an existing raster image format (use photo.export instead).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library PDF), format ("png" or "jpeg"; "tiff" is rejected by the Library), optional pages (non-empty array of 1-based page numbers), optional dpi (18–1200, default 150), optional quality (integer 1–100, default 85 for jpeg), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput, resultAssetIds, notices, message, errorId, and updatedAt; poll id with pdf.job.get.\nSide effects: Queues an asynchronous job that saves rendered page images as new Library assets and never modifies the source PDF.\nFails when: invalid_input if format is "tiff", dpi/quality/pages are out of range, id equals assetId, or source is not a PDF; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 PdfCraft jobs are active; unavailable if PdfCraft is unavailable or removed.\nExample requests: "save page 1 of this PDF as a PNG"; "export all pages of my PDF as JPEG images at 300 DPI".',
      keywords: ['export pdf pages', 'pdf to png', 'pdf to jpeg', 'render pdf images'],
      usageNotes: jobNotes, run: (input, context) => runtime.queue(exportPlan(input), context) }),
    defineTool({ id: 'pdf.ocr', risk: 'write',
      input: ocrInput, example: target,
      description: 'Create a searchable PDF using macOS Vision OCR when supported; currently unavailable in this PdfCraft release.\nUse when: Only if a future PdfCraft release enables macOS Vision OCR import — in the current release this tool always refuses with unavailable.\nDon\'t use when: Inspecting PDF metadata (use pdf.inspect instead) or running non-OCR PdfCraft catalog commands (use pdf.run_command instead).\nArguments: id (fresh UUID), assetId (UUID of source Library PDF), optional pages (non-empty array of positive page numbers), optional dpi (72–600), optional skip_text_pages (boolean), optional stripMetadata (boolean).\nReturns: Does not return a job in this release; always throws an unavailable refusal.\nSide effects: None in this release because execution is immediately refused.\nFails when: unavailable always in this PdfCraft release because it cannot import macOS Vision results into a searchable PDF; invalid_input if schema validation fails.\nExample requests: "make this scanned PDF searchable with OCR"; "recognize text in this PDF".',
      keywords: ['pdf ocr', 'searchable pdf', 'recognize pdf text', 'scan to text'],
      run: () => { throw new Refusal('unavailable', 'This PdfCraft release cannot import macOS Vision results into a searchable PDF.'); } }),
    defineTool({ id: 'pdf.run_command', risk: 'write',
      input: anyCommandInput, example: { ...target, steps: [{ command: 'file.properties', params: {} }] },
      description: 'Queue a PdfCraft job that runs 1 to 8 PdfCraft catalog commands in order on a Library PDF and saves the result as a new Library PDF.\nUse when: Executing advanced PdfCraft operations discovered via pdf.list_commands and pdf.describe_command that are not covered by dedicated tools.\nDon\'t use when: Making a PDF from pictures (use pdf.from_images instead), looking at a page (use pdf.look instead), listing available commands (use pdf.list_commands instead), reading a command\'s parameter docs (use pdf.describe_command instead), merging/splitting/compressing/exporting pages (use pdf.merge, pdf.split, pdf.compress, or pdf.export instead), or running OCR commands ocr.recognize/ocr.recognize_batch (blocked by schema; see pdf.ocr).\nArguments: id (fresh UUID distinct from assetId), assetId (UUID of source Library PDF), steps (1–8 objects of { command, params } with command matching ^[a-z][a-z0-9_.-]*$; omit doc to target the staged PDF; only the exact text key accepts literal paths or links), optional stripMetadata (boolean).\nReturns: Queued DocumentJob with id, assetId, operation, state, progress, engineOutput (step text output once finished), resultAssetIds, notices, message, errorId, and updatedAt; poll id with pdf.job.get.\nSide effects: Queues an asynchronous job that saves the staged document as a new Library PDF and never modifies the source PDF.\nFails when: invalid_input if steps fail hygiene checks, invoke ocr.recognize/ocr.recognize_batch, exceed 8 steps, id equals assetId, or source is not a PDF; not_found if assetId is missing; conflict if id was already used for a different job; busy if 8 PdfCraft jobs are active; unavailable if PdfCraft is unavailable or removed.\nExample requests: "run a PdfCraft catalog command to rotate pages in this PDF"; "execute a sequence of PdfCraft operations on my document".',
      keywords: ['run pdfcraft command', 'pdf catalog command', 'advanced pdf edit', 'batch pdf steps'],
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
