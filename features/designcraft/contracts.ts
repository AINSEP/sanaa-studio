import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** Writes use a fresh ID for the result. The host stages the Library source and chooses the output path. */
const target = { id, assetId: id };
export const inspectInput = z.strictObject({ assetId: id });

/** file.exportPdf uses 1-based positions. Omitting pages exports the full document. */
const pdfPages = z.union([
  z.array(z.number().int().positive()).min(1).max(256),
  z.string().max(512).regex(/^[1-9][0-9]*(?:-[1-9][0-9]*)?(?:,[1-9][0-9]*(?:-[1-9][0-9]*)?)*$/),
]);

export const exportInput = z.strictObject({
  ...target,
  format: z.literal('pdf'),
  pages: pdfPages.optional(),
  standard: z.enum(['none', 'x4', 'x1a', 'a2b']).optional(),
  bleed: z.boolean().optional(),
  spreads: z.boolean().optional(),
  tagged: z.boolean().optional(),
  compressImages: z.boolean().optional(),
});

/** file.open detects the source format. file.saveAs picks the target format by the host's output extension. */
export const convertInput = z.discriminatedUnion('format', [
  z.strictObject({ ...target, format: z.literal('designcraft') }),
  z.strictObject({ ...target, format: z.literal('idml'), allowLoss: z.boolean().default(false) }),
]);

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const commandStep = z.strictObject({
  command: z.string().min(1).max(128).regex(/^[A-Za-z][A-Za-z0-9.]*$/),
  params: z.record(z.string(), z.unknown()),
});
type CommandStep = z.output<typeof commandStep>;

export const runCommandInput = z.strictObject({
  ...target,
  steps: z.array(commandStep).min(1).max(maxSteps, { abort: true }),
}).superRefine(({ steps }, context) => {
  const issues = steps.flatMap((step, index) => {
    const issue = stepIssue(step);
    return issue ? [{ ...issue, path: ['steps', index, ...issue.path] }] : [];
  });
  for (const issue of issues) context.addIssue({ code: 'custom', ...issue });
  if (issues.length === 0 && jsonBytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps exceed 32 KB together.' });
  }
});

const open = 'file.open';
const save = 'file.saveAs';

export const designToolContracts = {
  'design.inspect': { risk: 'read', input: inspectInput, commands: { open, inspect: 'document.inspect' } },
  'design.export': { risk: 'write', input: exportInput, commands: { open, export: 'file.exportPdf' } },
  'design.convert': { risk: 'write', input: convertInput, commands: { open, save } },
  'design.run_command': { risk: 'write', input: runCommandInput, commands: { open, save } },
} satisfies Record<string, { risk: Risk; input: z.ZodType; commands: Record<string, string> }>;

type Parameter = { path: (string | number)[]; depth: number; key: string };
type StepIssue = { path: Parameter['path']; message: string };

const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0]|\u034F|[\u17B4-\u17B5]|[\uFE00-\uFE0F]|[\u{E0100}-\u{E01EF}]/u;
const absolutePath = /^\s*(?:[/\\]|[A-Za-z]:[/\\]|~[^\s/\\]*(?:[/\\]|$))/;
const parentSegment = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
const url = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
/** frame.create and text.insert use text for literal story content. File references use the job's staged paths. */
const nonPathKeys = new Set(['text']);
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
const scaleWords = new Set(['scale', 'percent', 'zoom']);
const encoder = new TextEncoder();

function jsonBytes(value: unknown) {
  return encoder.encode(JSON.stringify(value)).length;
}

function stepIssue({ params }: CommandStep): StepIssue | undefined {
  const path = ['params'];
  const issue = parameterIssue(params, { path, depth: 1, key: '' });
  if (issue) return issue;
  if (jsonBytes(params) > maxStepBytes) return { path, message: 'The step exceeds 16 KB of parameters.' };
}

function parameterIssue(value: unknown, parameter: Parameter): StepIssue | undefined {
  const { path, key } = parameter;
  const problem = (message: string) => ({ path, message });
  if (hiddenInKeys.test(key) || hiddenInValues.test(key)) return problem('Parameter names cannot contain hidden characters.');
  if (typeof value === 'string') return stringIssue(value, parameter);
  if (typeof value === 'number') return numberIssue(value, parameter);
  if (value === null || typeof value === 'boolean') return undefined;
  if (typeof value !== 'object' || !isJsonContainer(value)) return problem('Parameters must be JSON values.');
  return containerIssue(value, parameter);
}

function containerIssue(value: object, { path, depth, key }: Parameter): StepIssue | undefined {
  if (depth > maxDepth) return { path, message: 'Parameters cannot nest more than 8 levels.' };
  for (const [name, child] of Object.entries(value)) {
    const location = Array.isArray(value)
      ? { path: [...path, Number(name)], depth: depth + 1, key }
      : { path: [...path, name], depth: depth + 1, key: name };
    const issue = parameterIssue(child, location);
    if (issue) return issue;
  }
}

function isJsonContainer(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || prototype === Object.prototype || prototype === null;
}

function stringIssue(value: string, { key, path }: Parameter): StepIssue | undefined {
  if (hiddenInValues.test(value)) return { path, message: 'Parameter text cannot contain hidden characters.' };
  if (nonPathKeys.has(key)) return undefined;
  if (absolutePath.test(value) || parentSegment.test(value) || url.test(value)) {
    return { path, message: 'This parameter cannot contain an absolute path, parent path segment or URL.' };
  }
}

function numberIssue(value: number, { key, path }: Parameter): StepIssue | undefined {
  if (!Number.isFinite(value)) return { path, message: 'Parameter numbers must be finite.' };
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_.-]+/);
  const limit = words.some(word => sizeWords.has(word)) ? 16_384 : words.some(word => scaleWords.has(word)) ? 2000 : undefined;
  if (limit !== undefined && Math.abs(value) > limit) return { path, message: 'This parameter cannot exceed ' + limit + ' in magnitude.' };
}
