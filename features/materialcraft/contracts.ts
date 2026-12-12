import { exampleId, id, json, type Tool } from '@sanaa/contracts';
import { z } from 'zod';

const hiddenInKeys = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const hiddenInValues = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const absolute = /^\s*(?:[\\/]|[A-Za-z]:[\\/]|~[^\s/\\]*(?:[/\\]|$))/;
const parent = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
const carriesPath = (value: string) => absolute.test(value) || parent.test(value) || link.test(value);
const selector = z.string().min(1).max(256)
  .refine(value => !hiddenInKeys.test(value) && !carriesPath(value), 'Use a name or identifier without hidden characters or host paths.');
const graph = z.union([z.number().int().nonnegative(), selector]).optional();

/** The adapter supplies staging paths. Tool callers refer to Library assets and graphs by ID or name. */
export const inspectInput = z.strictObject({ assetId: id, graph });

/** `file.new` creates a material graph in its own package from an engine template. */
const pixels = z.number().int().min(16).max(8192);
const graphSide = pixels.refine(value => Number.isInteger(Math.log2(value)), 'Graph sizes must be powers of two.');
export const generateInput = z.strictObject({
  id,
  template: z.enum(['empty', 'pbr', 'atomics']),
  name: selector.optional(),
  size: graphSide.optional(),
  height: graphSide.optional(),
});

/** `file.export` describes these bake options. Headless MCP takes them through `outputs_export`. */
const target = { id, assetId: id };
export const exportInput = z.strictObject({
  ...target,
  graph,
  format: z.enum(['png', 'jpg', 'tga', 'bmp', 'webp', 'exr', 'hdr']).optional(),
  depth: z.literal([8, 16, 32]).optional(),
  size: z.union([pixels, z.tuple([pixels, pixels])]).optional(),
  outputs: z.array(selector).min(1).optional(),
  colorSpaces: z.record(selector, z.enum(['srgb', 'linear', 'raw'])).optional(),
});

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
// `graph.comment.add` and `graph.comment.edit` store `text` literally as a graph annotation.
const nonPathKeys = new Set(['text']);
const sizeWords = new Set(['width', 'height', 'size', 'radius', 'distance', 'length', 'spread']);
const scaleWords = new Set(['scale', 'percent', 'zoom']);

export const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128).refine(value => !hiddenInKeys.test(value), 'A command ID cannot contain hidden characters.'),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** The engine validates command IDs and their parameters. These checks apply before approval. */
export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(anyCommandStep).min(1).max(maxSteps),
}).superRefine(({ steps }, context) => {
  for (const [index, { params }] of steps.entries()) {
    // Bound recursion before serializing the parameters to measure their byte size.
    const issue = paramIssue(params, { path: [], key: '' }) ?? stepSizeIssue(params);
    if (issue) {
      context.addIssue({ code: 'custom', path: ['steps', index, 'params', ...issue.path], message: issue.message });
      return;
    }
  }
  if (bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps exceed 32 KB together.' });
  }
});
export type AnyCommandInput = z.output<typeof anyCommandInput>;

type Place = { path: (string | number)[]; key: string };
type ParamIssue = { path: Place['path']; message: string };

function bytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

function stepSizeIssue(params: Record<string, unknown>): ParamIssue | undefined {
  if (bytes(params) > maxStepBytes) return { path: [], message: 'The parameters exceed 16 KB.' };
}

function paramIssue(value: unknown, place: Place): ParamIssue | undefined {
  if (value === null || typeof value !== 'object') return leafIssue(value, place);
  if (place.path.length >= maxDepth) return { path: place.path, message: 'Parameters nest more than 8 levels deep.' };
  if (!Array.isArray(value) && !plainObject(value)) return { path: place.path, message: 'Use a JSON object or array.' };
  const entries = Array.isArray(value) ? Array.from(value, (item, index) => [index, item] as const) : Object.entries(value);
  for (const [key, item] of entries) {
    const issue = childIssue(item, key, place);
    if (issue) return issue;
  }
  return undefined;
}

function plainObject(value: object) {
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function childIssue(value: unknown, key: string | number, parent: Place): ParamIssue | undefined {
  const path = [...parent.path, key];
  // Array items inherit the field's key so that a list of dimensions gets the same numeric limit.
  if (typeof key === 'number') return paramIssue(value, { path, key: parent.key });
  if (hiddenInKeys.test(key)) return { path, message: 'A parameter name contains hidden characters.' };
  return paramIssue(value, { path, key });
}

function leafIssue(value: unknown, { path, key }: Place): ParamIssue | undefined {
  if (!json.safeParse(value).success) return { path, message: 'Use a JSON value.' };
  if (typeof value === 'number') {
    const limit = numericLimit(key);
    if (Math.abs(value) > limit) return { path, message: 'This parameter must be between -' + limit + ' and ' + limit + '.' };
  }
  if (typeof value !== 'string') return undefined;
  if (hiddenInValues.test(value)) return { path, message: 'A parameter contains hidden characters.' };
  if (!nonPathKeys.has(key) && carriesPath(value)) return { path, message: 'Use a value without an absolute path, parent path segment or URL.' };
  return undefined;
}

function numericLimit(key: string) {
  const words = key.replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase().split(/[\s_.-]+/);
  if (words.some(word => sizeWords.has(word))) return 16_384;
  if (words.some(word => scaleWords.has(word))) return 2000;
  return Infinity;
}

/** A static catalog ID for each purpose-built tool. `run_command` gets its IDs from the caller's steps. */
export const materialCommands = {
  'material.inspect': 'session.inspect',
  'material.generate': 'file.new',
  'material.export': 'file.export',
} as const;

const exampleTarget = { id: '00000000-0000-4000-8000-000000000002', assetId: exampleId };
type ToolInput<S extends z.ZodType> = Pick<Tool, 'id' | 'risk'> & { input: S; example: z.input<S> };

export const materialToolContracts = {
  inspect: { id: 'material.inspect', risk: 'read', input: inspectInput, example: { assetId: exampleId, graph: 0 } } satisfies ToolInput<typeof inspectInput>,
  generate: { id: 'material.generate', risk: 'write', input: generateInput, example: { id: exampleTarget.id, template: 'atomics', size: 1024 } } satisfies ToolInput<typeof generateInput>,
  export: { id: 'material.export', risk: 'write', input: exportInput, example: { ...exampleTarget, format: 'png', depth: 8 } } satisfies ToolInput<typeof exportInput>,
  runCommand: { id: 'material.run_command', risk: 'write', input: anyCommandInput, example: { ...exampleTarget, steps: [
    { command: 'graph.comment.add', params: { text: 'Surface detail' } },
  ] } } satisfies ToolInput<typeof anyCommandInput>,
};
