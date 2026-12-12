import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** Engine photo IDs and output paths come from staging. The caller supplies Library and job UUIDs. */
const target = { id, assetId: id };
export const inspectInput = z.strictObject({ assetId: id });

const level = z.number().min(-100).max(100).optional();
const developValues = z.strictObject({
  'light.exposure': z.number().min(-5).max(5).optional(),
  'light.contrast': level,
  'light.highlights': level,
  'light.shadows': level,
  'light.whites': level,
  'light.blacks': level,
  'color.vibrance': level,
  'color.saturation': level,
}).refine(values => Object.values(values).some(value => value !== undefined), 'Set at least one develop control.');
export const applyInput = z.strictObject({ ...target, values: developValues });

/** The image formats shared with PhotoCraft's Library publishing path. */
export const exportFormat = z.enum(['png', 'jpeg', 'webp']);
export const exportInput = z.strictObject({
  ...target,
  format: exportFormat,
  quality: z.number().int().min(1).max(100).optional(),
  /** Zero is LightCraft's full-size option. The harness checks the rendered image's size. */
  longEdge: z.number().int().min(0).max(8192).optional(),
});

export const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const anyCommandStep = z.strictObject({ command: z.string().min(1).max(128), params: z.record(z.string(), z.unknown()) });

/** The catalog tells callers which IDs and parameters the pinned engine understands. */
export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(anyCommandStep).min(1).max(maxSteps),
  format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const [index, step] of steps.entries()) {
    const issue = stepProblem(step);
    if (issue) context.addIssue({ code: 'custom', path: ['steps', index, ...issue.path], message: issue.message });
  }
  if (context.issues.length === 0 && bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps exceed 32 KB together.' });
  }
});

/** The typed commands take a safe subset of the catalog parameters. Catalog steps supply their own command IDs. */
export const lightcraftToolContracts = {
  'light.inspect': { command: 'photo.inspect', risk: 'read', input: inspectInput },
  'light.apply': { command: 'develop.set', risk: 'write', input: applyInput, approvalLabel: 'Apply photo adjustments' },
  'light.export': { command: 'app.export', risk: 'write', input: exportInput, approvalLabel: 'Export a photo' },
  'light.run_command': { risk: 'write', input: anyCommandInput, approvalLabel: 'Run a LightCraft command' },
} as const satisfies Record<string, { command?: string; risk: Risk; input: z.ZodType; approvalLabel?: string }>;

type Step = z.output<typeof anyCommandStep>;
type Issue = { path: (string | number)[]; message: string };
type Parameter = { path: Issue['path']; key: string };

// Explicit free text in the catalog, such as app.export's watermark.text and slideshow identity-plate text.
const nonPathKeys = new Set(['text']);
const hidden = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]|\u034F|\u115F|\u1160|\u17B4|\u17B5|\u3164|\uFFA0/u;
const absolute = /^\s*(?:[/\\]|[A-Za-z]:[/\\]|~[^\s/\\]*(?:[/\\]|$))/;
const parent = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
const sizeWord = /\b(?:width|height|size|radius|distance|length|spread|edge)\b/;
const scaleWord = /\b(?:scale|percent|zoom)\b/;

function bytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function stepProblem(step: Step): Issue | undefined {
  if (hidden.test(step.command)) return { path: ['command'], message: 'The command ID has hidden or control characters.' };
  const params = { path: ['params'], key: '' };
  const issue = parameterProblem(step.params, params, 1);
  if (issue) return issue;
  if (bytes(step.params) > maxStepBytes) return { path: params.path, message: 'The parameters exceed 16 KB.' };
  return undefined;
}

function parameterProblem(value: unknown, parameter: Parameter, depth: number): Issue | undefined {
  const { path, key } = parameter;
  if (typeof value === 'string') return issueAt(path, stringProblem(value, key));
  if (typeof value === 'number') return issueAt(path, numberProblem(value, key));
  if (value === null || typeof value === 'boolean') return undefined;
  if (typeof value !== 'object') return { path, message: 'Parameters must be JSON values.' };
  if (depth > maxDepth) return { path, message: 'Parameters nest more than 8 levels deep.' };
  if (Array.isArray(value)) return nestedProblem(value.entries(), parameter, depth);
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) {
    return { path, message: 'Parameters must be JSON values.' };
  }
  return nestedProblem(Object.entries(value), parameter, depth);
}

function nestedProblem(entries: Iterable<[string | number, unknown]>, parameter: Parameter, depth: number): Issue | undefined {
  for (const [key, value] of entries) {
    const path = [...parameter.path, key];
    const field = typeof key === 'string' ? key : parameter.key;
    if (hidden.test(field)) return { path, message: 'A parameter name has hidden or control characters.' };
    const issue = parameterProblem(value, { path, key: field }, depth + 1);
    if (issue) return issue;
  }
  return undefined;
}

function issueAt(path: Issue['path'], message: string | undefined): Issue | undefined {
  return message ? { path, message } : undefined;
}

function stringProblem(value: string, key: string): string | undefined {
  if (hidden.test(value.replace(/[\t\n]/g, ''))) return 'A parameter has hidden or control characters.';
  if (nonPathKeys.has(key)) return undefined;
  if (absolute.test(value)) return 'A parameter contains an absolute path.';
  if (parent.test(value)) return 'A parameter contains a parent path segment (..).';
  if (link.test(value)) return 'A parameter contains a link.';
  return undefined;
}

function numberProblem(value: number, key: string): string | undefined {
  if (!Number.isFinite(value)) return 'A number must be finite.';
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ').toLowerCase();
  if (sizeWord.test(words) && Math.abs(value) > 16_384) return 'A size exceeds 16384.';
  if (scaleWord.test(words) && Math.abs(value) > 2000) return 'A scale exceeds 2000.';
  return undefined;
}
