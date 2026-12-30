import { stepIssues } from '@sanaa/craft/hygiene';
import { Refusal, id } from '@sanaa/contracts';
import { z } from 'zod';

const editTarget = { id, assetId: id, stripMetadata: z.boolean().optional() };
const pageNumber = z.number().int().positive();
const pages = z.array(pageNumber).min(1);

/** Sanaa opens assets by UUID and chooses the engine's document IDs and staging paths. */
export const inspectInput = z.strictObject({ assetId: id });

const pageRange = z.string().max(1024).regex(/^ *[1-9]\d*(?: *- *[1-9]\d*)?(?: *, *[1-9]\d*(?: *- *[1-9]\d*)?)* *$/);
export const mergeInput = z.strictObject({
  id, stripMetadata: editTarget.stripMetadata,
  sources: z.array(z.strictObject({ assetId: id, pages: pageRange.optional() })).min(2),
  field_conflicts: z.enum(['rename', 'merge']).optional(),
});

/** One job can publish multiple PDFs. Pick exactly one of the four engine split modes. */
export const splitInput = z.union([
  z.strictObject({ ...editTarget, every: pageNumber }),
  z.strictObject({ ...editTarget, before: pages }),
  z.strictObject({ ...editTarget, bookmarks: z.literal(true) }),
  z.strictObject({ ...editTarget, max_mb: z.number().positive() }),
]);

export const compressInput = z.strictObject(editTarget);

export const exportInput = z.strictObject({
  ...editTarget,
  format: z.enum(['png', 'jpeg', 'tiff']),
  pages: pages.optional(),
  dpi: z.number().min(18).max(1200).optional(),
  quality: z.number().int().min(1).max(100).optional(),
});

/** One page per Library picture. Without a size, each page takes its picture's own proportions. */
const paperSizes = {
  a3: { width: 842, height: 1191 }, a4: { width: 595, height: 842 }, a5: { width: 420, height: 595 },
  letter: { width: 612, height: 792 }, legal: { width: 612, height: 1008 },
} as const;
const side = z.number().min(3);
export const fromImagesInput = z.strictObject({
  id, stripMetadata: editTarget.stripMetadata,
  assetIds: z.array(id).min(1).max(640),
  pageSize: z.enum(['a3', 'a4', 'a5', 'letter', 'legal']).optional(),
  width: side.optional(), height: side.optional(),
}).superRefine(({ pageSize, width, height }, context) => {
  if ((width === undefined) !== (height === undefined)) {
    context.addIssue({ code: 'custom', path: [width === undefined ? 'width' : 'height'], message: 'Give width and height together.' });
  }
  if (pageSize && (width !== undefined || height !== undefined)) {
    context.addIssue({ code: 'custom', path: ['pageSize'], message: 'Give either pageSize or width and height.' });
  }
});

/** The page size in points that the caller asked for, if any. */
export function requestedPage({ pageSize, width, height }: z.output<typeof fromImagesInput>): PageSize | undefined {
  if (pageSize) return paperSizes[pageSize];
  return width !== undefined && height !== undefined ? { width, height } : undefined;
}

/** A picture of one page of a Library PDF, at most `maxSize` pixels on its longer side. */
export const lookInput = z.strictObject({
  assetId: id, page: pageNumber.default(1), maxSize: z.number().int().min(64).max(1568).default(1024),
});

/** Searchable PDF output. The caller has no control over the recognizer or model settings. */
export const ocrInput = z.strictObject({
  ...editTarget,
  pages: pages.optional(),
  dpi: z.number().min(72).max(600).optional(),
  skip_text_pages: z.boolean().optional(),
});

/** The host must pass this check before recognizing text. PdfCraft 0.23.2 itself provides no Vision backend. */
export function requireVisionOcr(options: { platform: string; visionAvailable: boolean }): void {
  if (options.platform !== 'darwin') throw new Refusal('unavailable', 'PdfCraft OCR requires macOS Vision.');
  if (!options.visionAvailable) throw new Refusal('unavailable', 'macOS Vision OCR is unavailable on this computer.');
}

const commandStep = z.strictObject({
  command: z.string().min(1).max(128).regex(/^[a-z][a-z0-9_.-]*$/), params: z.record(z.string(), z.json()),
});
export const pdfHygiene = { label: 'PdfCraft', caseSensitiveText: true, revertTool: 'pdf.document.revert' };
const recognitionCommands = new Set(['ocr.recognize', 'ocr.recognize_batch']);

const commandSteps = z.array(commandStep).min(1);

function checkCommands({ steps }: { steps: z.output<typeof commandSteps> }, context: z.RefinementCtx) {
  for (const issue of stepIssues(steps, pdfHygiene)) {
    context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
  }
  for (const [index, step] of steps.entries()) {
    if (recognitionCommands.has(step.command)) {
      context.addIssue({ code: 'custom', path: ['steps', index, 'command'], message: 'Use pdf.ocr for recognition with macOS Vision.' });
    }
  }
}

export const anyCommandInput = z.strictObject({ ...editTarget, steps: commandSteps }).superRefine(checkCommands);

/* Inputs of the tools that work on the PDF open in the editor. */
const page = z.int().positive().optional();
export const documentInput = z.strictObject({});
export const documentOpenInput = z.strictObject({ assetId: id });
export const documentLookInput = z.strictObject({ page });
export const documentEditInput = z.strictObject({ steps: commandSteps, page }).superRefine(checkCommands);
export const documentSaveInput = z.strictObject({ id, name: z.string().trim().min(1).max(120).optional() });

export type PdfFormat = 'pdf' | 'png' | 'jpeg';
export type PageSize = { width: number; height: number };
export type PdfJobInput = { documentCommands?: ReadonlySet<string>; page?: PageSize };
/** What the engine is asked to read: an asset's properties, or also a picture of one of its pages. */
export type PdfRead = string | z.output<typeof lookInput>;
/** `png` (base64) is present only when a page picture was asked for. */
export type PdfInspection = { assetId: string; mime: string; pages: number; editable: boolean; encrypted: boolean; version: string; png?: string };

export type AnyCommandInput = z.output<typeof anyCommandInput>;

export const pdfToolContracts = {
  'pdf.inspect': { risk: 'read', command: 'file.properties', input: inspectInput },
  'pdf.look': { risk: 'read', input: lookInput },
  'pdf.from_images': { risk: 'write', input: fromImagesInput },
  'pdf.merge': { risk: 'write', command: 'page.combine', input: mergeInput },
  'pdf.split': { risk: 'write', command: 'page.split', input: splitInput },
  'pdf.compress': { risk: 'write', command: 'optimize.reduce', input: compressInput },
  'pdf.export': { risk: 'write', command: 'export.image', input: exportInput },
  'pdf.ocr': { risk: 'write', command: 'ocr.recognize', input: ocrInput },
  'pdf.run_command': { risk: 'write', input: anyCommandInput },
} as const;
