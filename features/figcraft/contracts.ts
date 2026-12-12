import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import type { figcraftManifest } from './manifest.js';

// Library IDs let the harness select the staged input and output. Callers supply no filesystem paths.
const target = { id, assetId: id };
const layerId = z.union([z.int().nonnegative(), z.string().max(41).regex(/^\d+(?::\d+)?$/u)]);
const layerIds = z.array(layerId).min(1).optional();
const exportFormat = z.enum(['png', 'jpg', 'svg', 'pdf', 'webp', 'xml', 'fig', 'penpot']);

/** The layer and tree controls from inspect.designContext. */
export const inspectInput = z.strictObject({
  assetId: id,
  ids: layerIds,
  scope: z.enum(['selection', 'page', 'document']).optional(),
  depth: z.int().nonnegative().optional(),
  maxNodes: z.int().positive().optional(),
});

/** A single Library export using file.export. The harness supplies the output path. */
export const exportInput = z.strictObject({
  ...target,
  ids: layerIds,
  format: exportFormat,
  scale: z.number().gt(0).max(64).optional(),
  quality: z.int().min(1).max(100).optional(),
  contentsOnly: z.boolean().optional(),
  includeBoundingBox: z.boolean().optional(),
});

/** Whole-file conversion. The CLI chooses the conversion format from the staged output's extension. */
export const convertInput = z.strictObject({
  ...target,
  format: z.enum(['figcraft', 'json', 'svg', 'png', 'jpg', 'webp', 'pdf', 'fig', 'penpot']),
  strict: z.boolean().describe('Fail on conversion loss. Available for figcraft, fig and penpot output.').optional(),
}).superRefine(({ format, strict }, context) => {
  if (strict && !['figcraft', 'fig', 'penpot'].includes(format)) {
    context.addIssue({ code: 'custom', path: ['strict'], message: 'Strict conversion requires figcraft, fig or penpot output.' });
  }
});

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;

const commandStep = z.strictObject({ command: z.string().min(1).max(128), params: z.record(z.string(), z.unknown()) });
type CommandStep = z.output<typeof commandStep>;

/** Run catalog commands on a private copy of one Library asset. The engine validates command-specific parameters. */
export const anyCommandInput = z.strictObject({ ...target, steps: z.array(commandStep).min(1).max(maxSteps) })
  .superRefine(({ steps }, context) => {
    const issues = steps.flatMap((step, index) => {
      const issue = stepIssue(step);
      return issue ? [{ path: ['steps', index, ...issue.path], message: `Step ${index + 1}: ${issue.message}` }] : [];
    });
    if (issues.length === 0 && byteLength(steps) > maxStepsBytes) {
      issues.push({ path: ['steps'], message: 'Steps together must fit in 32 KB of JSON.' });
    }
    for (const issue of issues) context.addIssue({ code: 'custom', ...issue });
  });

type ToolContract = { risk: Risk; input: z.ZodType; commands?: readonly string[] };

export const figcraftToolContracts = {
  'fig.inspect': { risk: 'read', input: inspectInput, commands: ['inspect.designContext'] },
  'fig.export': { risk: 'write', input: exportInput, commands: ['file.export'] },
  'fig.convert': { risk: 'write', input: convertInput, commands: ['file.open', 'file.saveAs', 'file.export'] },
  'fig.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Record<(typeof figcraftManifest.tools)[number], ToolContract>;

type Issue = { path: (string | number)[]; message: string };
type Parameter = { path: Issue['path']; key: string; depth: number };

// node.create accepts text (or characters) as the literal layer content. node.set also accepts characters.
const nonPathKeys = new Set(['text', 'characters']);
const hiddenInValue = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}]|\u034F|[\u115F\u1160\u3164\uFFA0]|[\u17B4-\u17B5]|[\uFE00-\uFE0F]|[\u{E0100}-\u{E01EF}]/u;
const absolutePath = /^\s*(?:\/|\\\\|[A-Za-z]:[\\/]|~[^\s/\\]*(?:[/\\]|$))/;
const parentSegment = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
const scaleWords = new Set(['scale', 'percent', 'zoom']);

function hiddenInKey(value: string) {
  return /[\t\n]/.test(value) || hiddenInValue.test(value);
}

function byteLength(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function stepIssue(step: CommandStep): Issue | undefined {
  if (hiddenInKey(step.command)) return { path: ['command'], message: 'Command ID contains hidden or control characters.' };
  const issue = parameterIssue(step.params, { path: ['params'], key: '', depth: 1 });
  if (issue) return issue;
  if (byteLength(step.params) > maxStepBytes) return { path: ['params'], message: 'Parameters must fit in 16 KB of JSON.' };
}

/** The checks run in the input schema before approval. Part 2 applies the shared Craft hygiene and confinement. */
function parameterIssue(value: unknown, place: Parameter): Issue | undefined {
  if (value === null || typeof value !== 'object') {
    const message = leafIssue(value, place.key);
    return message ? { path: place.path, message } : undefined;
  }
  if (place.depth > maxDepth) return { path: place.path, message: 'Parameters may nest at most 8 levels deep.' };
  const children = parameterChildren(value);
  if (!children) return { path: place.path, message: 'Parameters must be JSON values.' };
  for (const [key, child] of children) {
    const issue = childIssue(key, child, place);
    if (issue) return issue;
  }
}

function childIssue(key: string | number, value: unknown, place: Parameter): Issue | undefined {
  const path = [...place.path, key];
  if (typeof key === 'string' && hiddenInKey(key)) return { path, message: 'Parameter name contains hidden or control characters.' };
  return parameterIssue(value, { path, key: typeof key === 'string' ? key : place.key, depth: place.depth + 1 });
}

function parameterChildren(value: object): Iterable<readonly [string | number, unknown]> | undefined {
  if (Array.isArray(value)) return value.entries();
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null) return Object.entries(value);
}

function leafIssue(value: unknown, key: string) {
  if (typeof value === 'string') return stringIssue(value, key);
  if (typeof value === 'number' && Number.isFinite(value)) return numberIssue(value, key);
  if (value !== null && typeof value !== 'boolean') return 'Parameters must be JSON values.';
}

function stringIssue(value: string, key: string) {
  if (hiddenInValue.test(value)) return 'Parameter contains hidden or control characters.';
  if (nonPathKeys.has(key)) return;
  if (absolutePath.test(value) || parentSegment.test(value) || link.test(value)) {
    return 'Parameter contains an absolute path, parent path segment or URL.';
  }
}

function numberIssue(value: number, key: string) {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase().split(/[\s_.-]+/);
  const limit = words.some(word => sizeWords.has(word)) ? 16_384 : words.some(word => scaleWords.has(word)) ? 2000 : undefined;
  if (limit !== undefined && Math.abs(value) > limit) return `Value must be at most ${limit} in magnitude.`;
}
