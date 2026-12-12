import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

const hiddenValue = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const hiddenKey = /[\t\n]/;
const absolutePath = /^\s*(?:\/|\\\\|[A-Za-z]:[\\/]|~[^\s/\\]*(?:[/\\]|$))/;
const parentPath = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;

// The catalog documents `text` as literal layer content. Selector keys such as `name` still get path checks.
const nonPathKeys = new Set(['text']);
const hiddenMessage = 'Contains hidden or control characters.';
const pathMessage = 'Contains an absolute path, a parent path segment or a URL.';
const checkedString = z.string().refine(value => !hasHiddenKey(value), hiddenMessage)
  .refine(value => !hasPath(value), pathMessage);
const safeString = checkedString.max(160);
const selector = z.union([z.number().int().positive(), safeString.min(1)]);

/** The output asset ID and the source Library video ID. The host supplies the staged file paths. */
const videoTarget = { id, assetId: id };
export const exportFormat = z.enum(['h264', 'hevc', 'av1', 'prores', 'webm']);

export const listInput = z.strictObject({ filter: safeString.optional() });
export const applyInput = z.strictObject({
  ...videoTarget,
  effect: safeString.min(1),
  layers: z.array(selector).min(1).max(64).optional(),
});
export const exportInput = z.strictObject({
  ...videoTarget,
  comp: selector.optional(),
  format: exportFormat.default('h264'),
  resolution: z.enum(['full', 'half', 'third', 'quarter']).optional(),
  audio: z.enum(['auto', 'on', 'off']).optional(),
});

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
const scaleWords = new Set(['scale', 'percent', 'zoom']);

export const anyCommandStep = z.strictObject({
  command: checkedString.min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

export const runCommandInput = z.strictObject({
  ...videoTarget,
  steps: z.array(anyCommandStep).min(1).max(maxSteps),
  format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  const issues = steps.flatMap((step, index) => {
    const problem = stepIssue(step);
    return problem ? [{ ...problem, path: ['steps', index, ...problem.path] }] : [];
  });
  for (const issue of issues) context.addIssue({ code: 'custom', ...issue });
  if (issues.length === 0 && bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps exceed 32 KiB together.' });
  }
});

export const effectToolContracts = {
  'effect.list': { risk: 'read', input: listInput, commands: ['effect.list'] },
  'effect.apply': { risk: 'write', input: applyInput, commands: ['effect.apply'] },
  'effect.export': { risk: 'write', input: exportInput, commands: ['renderQueue.add', 'renderQueue.render'] },
  'effect.run_command': { risk: 'write', input: runCommandInput },
} as const satisfies Record<string, { risk: Risk; input: z.ZodType; commands?: readonly string[] }>;

function hasHiddenKey(value: string) { return hiddenKey.test(value) || hiddenValue.test(value); }
function hasPath(value: string) { return absolutePath.test(value) || parentPath.test(value) || link.test(value); }
function bytes(value: unknown) { return new TextEncoder().encode(JSON.stringify(value)).length; }

type Location = { key: string; path: (string | number)[]; depth: number };
type Issue = { path: Location['path']; message: string };

function stepIssue({ params }: AnyCommandStep): Issue | undefined {
  const location = { key: '', path: ['params'], depth: 1 };
  const problem = parameterIssue(params, location);
  if (problem) return problem;
  if (bytes(params) > maxStepBytes) return { path: location.path, message: 'The step parameters exceed 16 KiB.' };
  return undefined;
}

function parameterIssue(value: unknown, location: Location): Issue | undefined {
  if (typeof value === 'string') return stringIssue(value, location);
  if (typeof value === 'number') return numberIssue(value, location);
  if (value === null || typeof value === 'boolean') return undefined;
  if (typeof value !== 'object') return { path: location.path, message: 'Expected a JSON value.' };
  if (location.depth > maxDepth) return { path: location.path, message: 'Parameters nest more than 8 levels deep.' };
  return nestedIssue(value, location);
}

function nestedIssue(value: object, location: Location): Issue | undefined {
  const entries = jsonEntries(value);
  if (!entries) return { path: location.path, message: 'Expected a JSON object or array.' };
  for (const [key, child] of entries) {
    const path = [...location.path, key];
    if (typeof key === 'string' && hasHiddenKey(key)) return { path, message: hiddenMessage };
    const childKey = typeof key === 'string' ? key : location.key;
    const issue = parameterIssue(child, { key: childKey, path, depth: location.depth + 1 });
    if (issue) return issue;
  }
  return undefined;
}

function jsonEntries(value: object): Iterable<[string | number, unknown]> | undefined {
  if (Array.isArray(value)) return value.entries();
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null) return Object.entries(value);
  return undefined;
}

function stringIssue(value: string, { key, path }: Location): Issue | undefined {
  if (hiddenValue.test(value)) return { path, message: hiddenMessage };
  if (!nonPathKeys.has(key) && hasPath(value)) return { path, message: pathMessage };
  return undefined;
}

function numberIssue(value: number, { key, path }: Location): Issue | undefined {
  if (!Number.isFinite(value)) return { path, message: 'Expected a finite number.' };
  const limit = numericLimit(key);
  if (limit !== undefined && Math.abs(value) > limit) return { path, message: 'Value must be within ±' + limit + '.' };
  return undefined;
}

function numericLimit(key: string) {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[\s_.-]+/);
  if (words.some(word => sizeWords.has(word))) return 16_384;
  if (words.some(word => scaleWords.has(word))) return 2000;
  return undefined;
}
