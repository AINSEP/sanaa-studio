import { Refusal, id } from '@sanaa/contracts';
import { z } from 'zod';

const editTarget = { id, assetId: id };
const pageNumber = z.number().int().positive();
const pages = z.array(pageNumber).min(1);

/** Sanaa opens assets by UUID and chooses the engine's document IDs and staging paths. */
export const inspectInput = z.strictObject({ assetId: id });

const pageRange = z.string().max(1024).regex(/^ *[1-9]\d*(?: *- *[1-9]\d*)?(?: *, *[1-9]\d*(?: *- *[1-9]\d*)?)* *$/);
export const mergeInput = z.strictObject({
  id,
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
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Variation_Selector}\u{115f}\u{1160}\u{3164}\u{ffa0}]|\u{034f}|\u{17b4}|\u{17b5}/u;
const hiddenInKeys = /[\t\n]/;
const absolutePath = /^\s*(?:[/\\]|[a-z]:|~[^\s/\\]*(?:[/\\]|$))/i;
const parentSegment = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
const scaleWords = new Set(['scale', 'percent', 'zoom']);
// PdfCraft uses text for page text and OCR review corrections. A path may be the literal text to print or correct.
const nonPathKeys = new Set(['text']);
// These registry commands invoke PdfCraft's own recognizers. Sanaa's OCR policy only allows macOS Vision.
const recognitionCommands = new Set(['ocr.recognize', 'ocr.recognize_batch']);

const commandStep = z.strictObject({
  command: z.string().min(1).max(128).regex(/^[a-z][a-z0-9_.-]*$/),
  params: z.record(z.string(), z.unknown()),
});
type CommandStep = z.output<typeof commandStep>;

/** Arbitrary registry commands use the same pre-approval hygiene limits as PhotoCraft. */
export const anyCommandInput = z.strictObject({
  ...editTarget,
  steps: z.array(commandStep).min(1).max(maxSteps),
}).superRefine(({ steps }, ctx) => {
  steps.forEach((step, index) => {
    const issue = stepIssue(step);
    if (issue) ctx.addIssue({ code: 'custom', path: ['steps', index, ...issue.path], message: issue.message });
  });
  if (ctx.issues.length === 0 && byteLength(steps) > maxStepsBytes) {
    ctx.addIssue({ code: 'custom', path: ['steps'], message: 'Steps together may use at most 32 KB of JSON.' });
  }
});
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

type ParamPath = (string | number)[];
type Issue = { path: ParamPath; message: string };
type Location = { path: ParamPath; key: string };

function byteLength(value: object): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function stepIssue(step: CommandStep): Issue | undefined {
  if (recognitionCommands.has(step.command)) {
    return { path: ['command'], message: 'Use pdf.ocr for recognition with macOS Vision.' };
  }
  const issue = objectIssue(step.params, { path: ['params'], key: '' });
  if (issue) return issue;
  if (byteLength(step.params) > maxStepBytes) return { path: ['params'], message: 'One step may use at most 16 KB of JSON.' };
}

function objectIssue(value: object, location: Location): Issue | undefined {
  if (location.path.length > maxDepth) return { path: location.path, message: 'Parameters may nest at most eight levels.' };
  for (const [name, item] of Object.entries(value)) {
    const child = Array.isArray(value)
      ? { path: [...location.path, Number(name)], key: location.key }
      : { path: [...location.path, name], key: name };
    if (hiddenInKeys.test(name) || hiddenInValues.test(name)) {
      return { path: child.path, message: 'Parameter names cannot contain hidden or control characters.' };
    }
    const issue = valueIssue(item, child);
    if (issue) return issue;
  }
}

function valueIssue(value: unknown, location: Location): Issue | undefined {
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') return stringIssue(value, location);
  if (typeof value === 'number' && Number.isFinite(value)) return numberIssue(value, location);
  if (isContainer(value)) return objectIssue(value, location);
  return { path: location.path, message: 'Parameters must contain only JSON values.' };
}

function isContainer(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || prototype === Object.prototype || prototype === null;
}

function stringIssue(value: string, { path, key }: Location): Issue | undefined {
  if (hiddenInValues.test(value)) return { path, message: 'Parameters cannot contain hidden or control characters.' };
  if (nonPathKeys.has(key)) return;
  if (absolutePath.test(value) || parentSegment.test(value) || link.test(value)) {
    return { path, message: 'Parameters cannot contain absolute paths, parent path segments, or links.' };
  }
}

function numberIssue(value: number, { path, key }: Location): Issue | undefined {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[\s_.-]+/);
  const limit = words.some(word => sizeWords.has(word)) ? 16_384 : words.some(word => scaleWords.has(word)) ? 2000 : undefined;
  if (limit !== undefined && Math.abs(value) > limit) return { path, message: 'Parameter magnitude may be at most ' + limit + '.' };
}
