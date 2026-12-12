import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** `id` identifies the write and its new Library asset; `assetId` identifies the source. */
const target = { id, assetId: id };

export const inspectInput = z.strictObject({ assetId: id });

/** AniCraft uses zero-based frames in command params. The harness supplies the output path. */
const frame = z.number().int().nonnegative().optional();
const scale = z.number().positive().max(4).optional();
const background = z.boolean().optional();
const range = { from: frame, to: frame, scale };
const animation = { ...range, loop: z.union([z.boolean(), z.number().int().min(0).max(65_535)]).optional(), background };

export const exportCommands = {
  png: 'file.export_png',
  gif: 'file.export_gif',
  apng: 'file.export_apng',
  webp: 'file.export_webp',
} as const;

export const exportInput = z.discriminatedUnion('format', [
  z.strictObject({ ...target, format: z.literal('png'), frame, scale, background }),
  z.strictObject({ ...target, format: z.literal('gif'), ...range, loop: z.boolean().optional() }),
  z.strictObject({ ...target, format: z.literal('apng'), ...animation }),
  z.strictObject({ ...target, format: z.literal('webp'), ...animation }),
]).refine(input => !('from' in input) || input.from === undefined || input.to === undefined || input.from <= input.to,
  { path: ['to'], message: 'The last frame must be at or after the first frame.' });

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;

const anyCommandStep = z.strictObject({
  command: z.string().max(128).regex(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/, 'Use a dot-separated AniCraft command ID.'),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** AniCraft checks parameter semantics. Sanaa checks shape and hygiene before approval. */
export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(anyCommandStep).min(1).max(maxSteps),
}).superRefine(({ steps }, context) => {
  if (steps.length > maxSteps) return;
  const issues = steps.flatMap(stepIssues);
  for (const issue of issues) context.addIssue({ code: 'custom', ...issue });
  if (issues.length === 0 && bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps exceed 32 KiB together.' });
  }
});

export const anicraftToolContracts = {
  'anim.inspect': { risk: 'read', input: inspectInput, command: 'doc.info' },
  'anim.export': { risk: 'write', input: exportInput, commands: exportCommands },
  'anim.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Record<string, { risk: Risk; input: z.ZodType; command?: string; commands?: typeof exportCommands }>;

type Field = { path: (string | number)[]; key: string; depth: number };
type Issue = { path: Field['path']; message: string };

const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\u{115F}\u{1160}\u{180E}\u{3164}\u{FFA0}]|\u{034F}|[\u{17B4}-\u{17B5}]|[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/u;
const hiddenInKeys = /[\t\n]/;
const absolute = /^\s*(?:\/|\\\\|[a-z]:[\\/]|~[^\s/\\]*(?:[/\\]|$))/i;
const parent = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;

// text.create and text.edit take literal text for the stage. Names can also participate in paths, including template filenames.
const nonPathKeys = new Set(['text']);
const sizeWords = /\b(?:width|height|size|radius|distance|length|spread)\b/;
const scaleWords = /\b(?:scale|percent|zoom)\b/;

function bytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function stepIssues(step: AnyCommandStep, index: number): Issue[] {
  const path = ['steps', index, 'params'];
  const problem = valueIssue(step.params, { path, key: '', depth: 1 });
  if (problem) return [problem];
  return bytes(step.params) > maxStepBytes ? [{ path, message: 'The step exceeds 16 KiB of parameters.' }] : [];
}

function valueIssue(value: unknown, field: Field): Issue | undefined {
  if (typeof value === 'string') return stringIssue(value, field);
  if (typeof value === 'number') return numberIssue(value, field);
  if (value === null || typeof value === 'boolean') return undefined;
  if (Array.isArray(value)) return childrenIssue(value.entries(), field);
  if (isJsonObject(value)) return childrenIssue(Object.entries(value), field);
  return { path: field.path, message: 'Parameters must be JSON values.' };
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function childrenIssue(children: Iterable<[string | number, unknown]>, field: Field): Issue | undefined {
  if (field.depth > maxDepth) return { path: field.path, message: 'Parameters nest more than 8 levels deep.' };
  for (const [key, item] of children) {
    const path = [...field.path, key];
    const next = { path, key: typeof key === 'string' ? key : field.key, depth: field.depth + 1 };
    if (typeof key === 'string' && (hiddenInKeys.test(key) || hiddenInValues.test(key))) {
      return { path, message: 'The parameter name contains hidden or control characters.' };
    }
    const problem = valueIssue(item, next);
    if (problem) return problem;
  }
  return undefined;
}

function stringIssue(value: string, { key, path }: Field): Issue | undefined {
  if (hiddenInValues.test(value)) return { path, message: 'The value contains hidden or control characters.' };
  if (nonPathKeys.has(key)) return undefined;
  if (absolute.test(value) || parent.test(value) || link.test(value)) {
    return { path, message: 'Use a staged relative path. Absolute paths, parent segments and links are refused.' };
  }
  return undefined;
}

function numberIssue(value: number, { key, path }: Field): Issue | undefined {
  if (!Number.isFinite(value)) return { path, message: 'The number must be finite.' };
  const limit = numericLimit(key);
  if (limit !== undefined && Math.abs(value) > limit) return { path, message: 'The value exceeds the limit of ' + limit + '.' };
  return undefined;
}

function numericLimit(key: string): number | undefined {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_-]/g, ' ').toLowerCase();
  if (sizeWords.test(words)) return 16_384;
  return scaleWords.test(words) ? 2000 : undefined;
}
