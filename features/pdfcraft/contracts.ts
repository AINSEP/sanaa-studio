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

const maxSteps = 8;
const commandStep = z.strictObject({
  command: z.string().min(1).max(128).regex(/^[a-z][a-z0-9_.-]*$/), params: z.record(z.string(), z.json()),
});
export const pdfHygiene = { label: 'PdfCraft', caseSensitiveText: true };
const recognitionCommands = new Set(['ocr.recognize', 'ocr.recognize_batch']);

const commandSteps = z.array(commandStep).min(1).max(maxSteps);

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
export type PdfJobInput = { documentCommands?: ReadonlySet<string> };
export type PdfInspection = { assetId: string; mime: string; pages: number; editable: boolean; encrypted: boolean; version: string };

export type AnyCommandInput = z.output<typeof anyCommandInput>;

export const pdfToolContracts = {
  'pdf.inspect': { risk: 'read', command: 'file.properties', input: inspectInput },
  'pdf.merge': { risk: 'write', command: 'page.combine', input: mergeInput },
  'pdf.split': { risk: 'write', command: 'page.split', input: splitInput },
  'pdf.compress': { risk: 'write', command: 'optimize.reduce', input: compressInput },
  'pdf.export': { risk: 'write', command: 'export.image', input: exportInput },
  'pdf.ocr': { risk: 'write', command: 'ocr.recognize', input: ocrInput },
  'pdf.run_command': { risk: 'write', input: anyCommandInput },
} as const;
