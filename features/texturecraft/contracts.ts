import { id, type Tool } from '@sanaa/contracts';
import { z } from 'zod';

const resolutions = z.literal([128, 256, 512, 1024, 2048, 4096, 8192]);
const rasterFormat = z.enum(['png', 'jpeg', 'webp']);
const target = { id, assetId: id };

const hiddenExtras = /\u034F|\u17B4|\u17B5|[\u115F\u1160\u3164\uFFA0]|\p{Variation_Selector}/u;
const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;
const absolute = /^\s*(?:[/\\]|[a-z]:|~[^\s/\\]*(?:[/\\]|$))/i;
const parent = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;

function pathLike(value: string) {
  return absolute.test(value) || parent.test(value) || link.test(value);
}

const plainName = z.string().min(1).max(128).refine(value => !hiddenInKeys.test(value) && !hiddenExtras.test(value) && !pathLike(value),
  'Use a name without paths, links or hidden characters.');

export const inspectInput = z.strictObject({ assetId: id });

/** A fresh job and the project.new parameters Sanaa exposes for a built-in mesh. */
export const generateInput = z.strictObject({
  id,
  mesh: z.enum(['material_ball', 'sphere', 'cube', 'rounded_cube', 'cylinder', 'torus', 'plane', 'crate', 'udim_plane']).optional(),
  resolution: resolutions.optional(),
  name: plainName.optional(),
  uvTiles: z.boolean().optional(),
  template: plainName.optional(),
});

/** The adapter supplies the staging directory. Sanaa exposes raster options from file.exportTextures. */
export const exportInput = z.strictObject({
  ...target,
  ts: z.union([z.number().int().nonnegative(), z.literal('all')]).optional(),
  preset: plainName.optional(),
  format: rasterFormat,
  size: resolutions.optional(),
});

export const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread', 'resolution']);
const scaleWords = new Set(['scale', 'percent', 'zoom']);

/** resource.text rasterizes this value as literal text. Names also identify presets or resources and keep path checks. */
const nonPathKeys = new Set(['text']);

export const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** The engine validates command IDs and parameter meaning. The contract checks all steps before approval. */
export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(anyCommandStep).min(1).max(maxSteps),
  format: rasterFormat.optional(),
}).superRefine(({ steps }, context) => {
  let valid = true;
  for (const [index, step] of steps.entries()) {
    const issue = stepProblem(step);
    if (!issue) continue;
    valid = false;
    context.addIssue({ code: 'custom', path: ['steps', index, ...issue.path], message: issue.message });
  }
  if (valid && bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps use more than 32 KiB of JSON together.' });
  }
});
export type AnyCommandInput = z.output<typeof anyCommandInput>;

export const textureToolContracts = {
  'texture.inspect': { risk: 'read', input: inspectInput, command: 'project.inspect' },
  'texture.generate': { risk: 'write', input: generateInput, command: 'project.new' },
  'texture.export': { risk: 'write', input: exportInput, command: 'file.exportTextures' },
  'texture.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Record<string, Pick<Tool, 'risk' | 'input'> & { command?: string }>;

type Path = (string | number)[];
type StepIssue = { path: Path; message: string };
type Place = { path: Path; key: string; depth: number };

function bytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function stepProblem(step: AnyCommandStep): StepIssue | undefined {
  if (hiddenInKeys.test(step.command) || hiddenExtras.test(step.command)) {
    return { path: ['command'], message: 'The command ID contains hidden or control characters.' };
  }
  const issue = parameterProblem(step.params, { path: ['params'], key: '', depth: 1 });
  if (issue) return issue;
  if (bytes(step.params) > maxStepBytes) return { path: ['params'], message: 'The parameters use more than 16 KiB of JSON.' };
  return undefined;
}

function parameterProblem(value: unknown, place: Place): StepIssue | undefined {
  if (typeof value === 'string') return stringProblem(value, place);
  if (typeof value === 'number') return numberProblem(value, place);
  if (value === null || typeof value === 'boolean') return undefined;
  if (typeof value !== 'object') return { path: place.path, message: 'Use only JSON values in command parameters.' };
  if (place.depth > maxDepth) return { path: place.path, message: 'Parameters can nest up to eight levels.' };
  return memberProblem(value, place);
}

function memberProblem(value: object, place: Place): StepIssue | undefined {
  const members: [string | number, unknown][] = Array.isArray(value) ? [...value.entries()] : Object.entries(value);
  for (const [key, item] of members) {
    const path = [...place.path, key];
    if (typeof key === 'string' && (hiddenInKeys.test(key) || hiddenExtras.test(key))) {
      return { path, message: 'The parameter name contains hidden or control characters.' };
    }
    const issue = parameterProblem(item, { path, key: typeof key === 'string' ? key : place.key, depth: place.depth + 1 });
    if (issue) return issue;
  }
  return undefined;
}

function stringProblem(value: string, place: Place): StepIssue | undefined {
  if (hiddenInValues.test(value) || hiddenExtras.test(value)) {
    return { path: place.path, message: 'The parameter contains hidden or control characters.' };
  }
  if (!nonPathKeys.has(place.key) && pathLike(value)) {
    return { path: place.path, message: 'Use a staged relative reference. Absolute paths, parent traversal and links are refused.' };
  }
  return undefined;
}

function numberProblem(value: number, place: Place): StepIssue | undefined {
  if (!Number.isFinite(value)) return { path: place.path, message: 'Use a finite number in command parameters.' };
  const words = place.key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[\s_.-]+/);
  if (words.some(word => sizeWords.has(word)) && Math.abs(value) > 16_384) {
    return { path: place.path, message: 'The size must be within 16384.' };
  }
  if (words.some(word => scaleWords.has(word)) && Math.abs(value) > 2000) {
    return { path: place.path, message: 'The scale must be within 2000.' };
  }
  return undefined;
}
