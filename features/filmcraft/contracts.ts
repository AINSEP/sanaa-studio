import { id } from '@sanaa/contracts';
import { z } from 'zod';

// Sanaa stages Library assets and chooses all output paths. The write ID names the new result.
const target = { id, assetId: id };
const seconds = z.number().nonnegative();
const timeRange = { startSeconds: seconds, endSeconds: seconds };
const increasing = ({ startSeconds, endSeconds }: { startSeconds: number; endSeconds: number }) => endSeconds > startSeconds;
const rangeError = { path: ['endSeconds'], message: 'The end must be after the start.' };

/** Single-file video formats from file.exportMedia. */
export const exportFormat = z.enum(['h264', 'prores', 'dnxhr', 'mjpeg']);
const uint32 = z.number().int().positive().max(0xffff_ffff);
const side = uint32.max(8192);
const encoding = {
  format: exportFormat,
  width: side.optional(),
  height: side.optional(),
  fps: z.number().positive().optional(),
  bitrateKbps: uint32.optional(),
  quality: z.number().int().min(0).max(100).optional(),
  audio: z.boolean().optional(),
};

export const inspectInput = z.strictObject({ assetId: id });
export const trimInput = z.strictObject({ ...target, ...timeRange, format: exportFormat.optional() }).refine(increasing, rangeError);
/** Import the sources in this order, then put their FilmCraft item IDs in file.newSequenceFromClip's items. */
export const concatInput = z.strictObject({ id, assetIds: z.array(id).min(2).max(32), format: exportFormat.optional() });
export const transcodeInput = z.strictObject({ ...target, ...encoding });

const sequenceExport = { ...target, ...encoding, sequence: z.number().int().positive().optional() };
export const exportInput = z.union([
  z.strictObject({ ...sequenceExport, range: z.enum(['entire', 'inOut', 'workArea']).optional() }),
  z.strictObject({ ...sequenceExport, range: z.literal('custom'), ...timeRange }).refine(increasing, rangeError),
]);

export const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const anyCommandStep = z.strictObject({ command: z.string().min(1).max(128), params: z.record(z.string(), z.unknown()) });
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** FilmCraft validates command parameters after Sanaa's input checks. Steps use PhotoCraft's command/params shape. */
export const runCommandInput = z.strictObject({
  ...target, steps: z.array(anyCommandStep).min(1).max(maxSteps), format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  const issues = steps.flatMap((step, index) => {
    const issue = stepProblem(step);
    return issue ? [{ ...issue, path: ['steps', index, ...issue.path] }] : [];
  });
  for (const issue of issues) context.addIssue({ code: 'custom', ...issue });
  if (issues.length === 0 && bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps exceed 32 KB together.' });
  }
});
export type RunCommandInput = z.output<typeof runCommandInput>;

const stageVideo = ['file.import', 'file.newSequenceFromClip'] as const;
const render = 'file.exportMedia';

/** Tool risks, input schemas and the engine commands used by each built-in plan. */
export const filmToolContracts = {
  'film.inspect': { risk: 'read', input: inspectInput, commands: ['file.mediaPropertiesFile'] },
  'film.trim': { risk: 'write', input: trimInput, commands: [...stageVideo, render] },
  'film.concat': { risk: 'write', input: concatInput, commands: [...stageVideo, render] },
  'film.transcode': { risk: 'write', input: transcodeInput, commands: [...stageVideo, render] },
  'film.export': { risk: 'write', input: exportInput, commands: [render] },
  'film.run_command': { risk: 'write', input: runCommandInput, commands: [...stageVideo, render] },
} as const;

// These checks follow PhotoCraft's stepIssues policy while the shared Craft harness is being built.
const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const hiddenInValues = /(?![\t\n])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const absolute = /^(?:[/\\]|[A-Za-z]:(?:\S|$)|~[^\s/\\]*(?:[/\\]|$))/;
const parent = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
// FilmCraft uses text for literal content, for example in captions and script lines.
const nonPathKeys = new Set(['text']);
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
const scaleWords = new Set(['scale', 'percent', 'zoom']);

type Path = (string | number)[];
type Place = { path: Path; key: string; depth: number };
type StepIssue = { path: Path; message: string };

function bytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function stepProblem(step: AnyCommandStep): StepIssue | undefined {
  if (hiddenInKeys.test(step.command)) return { path: ['command'], message: 'The command ID contains hidden characters.' };
  const issue = parameterProblem(step.params, { path: ['params'], key: '', depth: 1 });
  if (issue) return issue;
  if (bytes(step.params) > maxStepBytes) return { path: ['params'], message: 'The step exceeds 16 KB of parameters.' };
  return undefined;
}

function parameterProblem(value: unknown, place: Place): StepIssue | undefined {
  if (value === null || typeof value !== 'object') {
    const message = leafProblem(value, place.key);
    return message ? { path: place.path, message } : undefined;
  }
  if (place.depth > maxDepth) return { path: place.path, message: 'Parameters nest more than 8 levels deep.' };
  if (Array.isArray(value)) return childProblem(value.entries(), place);
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return { path: place.path, message: 'Parameters must be JSON values.' };
  return childProblem(Object.entries(value), place);
}

function childProblem(entries: Iterable<readonly [string | number, unknown]>, place: Place): StepIssue | undefined {
  for (const [key, value] of entries) {
    const path = [...place.path, key];
    // Array values keep the enclosing key, so a dimension or path in an array is still checked.
    const name = typeof key === 'string' ? key : place.key;
    if (hiddenInKeys.test(name)) return { path, message: 'A parameter name contains hidden characters.' };
    const issue = parameterProblem(value, { path, key: name, depth: place.depth + 1 });
    if (issue) return issue;
  }
  return undefined;
}

function leafProblem(value: unknown, key: string): string | undefined {
  if (typeof value === 'string') return stringProblem(value, key);
  if (typeof value === 'number' && Number.isFinite(value)) return numberProblem(value, key);
  if (value === null || typeof value === 'boolean') return undefined;
  return 'Parameters must be JSON values.';
}

function stringProblem(value: string, key: string): string | undefined {
  const literalText = nonPathKeys.has(key);
  if ((literalText ? hiddenInValues : hiddenInKeys).test(value)) return 'A parameter contains hidden characters.';
  if (literalText) return undefined;
  const path = value.trim();
  if (absolute.test(path) || parent.test(path) || link.test(path)) return 'Use a staged relative path without parent segments or a URL.';
  return undefined;
}

function numberProblem(value: number, key: string): string | undefined {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[\s_.-]+/);
  const limit = words.some(word => sizeWords.has(word)) ? 16_384 : words.some(word => scaleWords.has(word)) ? 2000 : Infinity;
  return Math.abs(value) > limit ? 'This parameter allows a magnitude of at most ' + limit + '.' : undefined;
}
