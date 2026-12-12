import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

const target = { id, assetId: id };
const engineId = z.number().int().nonnegative();
const exportFormat = z.enum(['wav', 'aiff', 'flac']);

const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\u115F\u1160\u3164\uFFA0]|\u034F|[\u17B4-\u17B5]|[\uFE00-\uFE0F]|[\u{E0100}-\u{E01EF}]/u;
const absolute = /^\s*(?:[\\/]|[A-Za-z]:|~[^\s/\\]*(?:[/\\]|$))/;
const parent = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
/** The Craft hygiene policy reserves `text` for literal content, which can quote paths and links. */
const nonPathKeys = new Set(['text']);
const pathLike = (value: string) => absolute.test(value) || parent.test(value) || link.test(value);
const reference = z.string().min(1).refine(value => value.trim().length > 0 && !hiddenInKeys.test(value) && !pathLike(value), {
  message: 'Use a value without hidden characters, an absolute path, a parent path segment or a link.',
});
/** SoundCraft positions are sample counts, seconds or time strings interpreted in the active session. */
const position = z.union([z.number().int(), z.strictObject({ seconds: z.number() }), reference]);
const edges = { start: position.optional(), end: position.optional() };

export const inspectInput = z.strictObject({ assetId: id, detail: z.enum(['summary', 'full']).optional() });

export const trimInput = z.strictObject({ ...target, clip: engineId, ...edges })
  .refine(({ start, end }) => start !== undefined || end !== undefined, 'Set the start, the end, or both.');

const track = z.union([engineId, reference]);
const mixTarget = { ...target, tracks: z.array(track).min(1).optional() };
export const mixInput = z.union([
  z.strictObject({ ...mixTarget, db: z.number().min(-144).max(12) }),
  z.strictObject({ ...mixTarget, delta_db: z.number() }),
]);

/** Sanaa provides the bounce path from staging. */
export const exportInput = z.strictObject({
  ...target, ...edges, format: exportFormat,
  bit_depth: z.union([z.literal(16), z.literal(24), z.enum(['16', '24', '32f'])]).optional(),
  source: reference.optional(), normalize: z.boolean().optional(), dither: z.boolean().optional(), fold_down: z.literal('stereo').optional(),
});

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const utf8 = new TextEncoder();
const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128).refine(command => !hiddenInKeys.test(command), 'Command IDs cannot contain hidden characters.'),
  params: z.record(z.string(), z.unknown()),
});

/** Catalog steps run in order. The engine validates command IDs and command-specific parameters. */
export const anyCommandInput = z.strictObject({
  ...target, steps: z.array(anyCommandStep).min(1).max(maxSteps), format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const [index, { params }] of steps.entries()) {
    const issue = findIssue(params, ['steps', index, 'params']);
    if (issue) context.addIssue({ code: 'custom', ...issue });
    else if (bytes(params) > maxStepBytes) {
      context.addIssue({ code: 'custom', path: ['steps', index, 'params'], message: 'A step allows at most 16 KB of parameters.' });
    }
  }
  if (context.issues.length === 0 && bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps allow at most 32 KB together.' });
  }
});

export const soundToolContracts = {
  'sound.inspect': { input: inspectInput, risk: 'read', command: 'session.inspect' },
  'sound.trim': { input: trimInput, risk: 'write', command: 'edit.trim_clip' },
  'sound.mix': { input: mixInput, risk: 'write', command: 'mix.volume' },
  'sound.export': { input: exportInput, risk: 'write', command: 'file.bounce_mix' },
  'sound.run_command': { input: anyCommandInput, risk: 'write' },
} as const satisfies Record<string, { input: z.ZodType; risk: Risk; command?: string }>;

function bytes(value: unknown) { return utf8.encode(JSON.stringify(value)).length; }

type ParamPath = (string | number)[];
type ParamIssue = { path: ParamPath; message: string };

/** Arrays inherit their parameter key. Objects check their own keys and values. */
function findIssue(value: unknown, path: ParamPath): ParamIssue | undefined {
  if (!value || typeof value !== 'object') return leafIssue(value, path);
  if (path.length - 2 > maxDepth) return { path, message: 'Parameters may nest at most 8 levels deep.' };
  if (Array.isArray(value)) return scanEntries(value.entries(), path);
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return { path, message: 'Parameters must be JSON values.' };
  return scanEntries(Object.entries(value), path);
}

function scanEntries(entries: Iterable<[string | number, unknown]>, path: ParamPath): ParamIssue | undefined {
  for (const [key, value] of entries) {
    const next = [...path, key];
    if (typeof key === 'string' && hiddenInKeys.test(key)) return { path: next, message: 'Parameter names cannot contain hidden characters.' };
    const issue = findIssue(value, next);
    if (issue) return issue;
  }
  return undefined;
}

function leafIssue(value: unknown, path: ParamPath): ParamIssue | undefined {
  if (typeof value === 'string') return stringIssue(value, path);
  if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return undefined;
  return { path, message: 'Parameters must be JSON values.' };
}

function stringIssue(value: string, path: ParamPath): ParamIssue | undefined {
  if (hiddenInKeys.test(value.replace(/[\t\n]/g, ''))) return { path, message: 'Parameter values cannot contain hidden characters.' };
  const key = path.findLast(part => typeof part === 'string') ?? '';
  if (!nonPathKeys.has(key) && pathLike(value)) return { path, message: 'Parameters cannot contain an absolute path, a parent path segment or a link.' };
  return undefined;
}
