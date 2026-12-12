import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;

/** The output asset ID and the Library presentation the host stages for the engine. */
const target = { id, assetId: id };
const slideIndex = z.number().int().nonnegative();

export const inspectInput = z.strictObject({ assetId: id });
export const exportInput = z.strictObject({
  ...target,
  format: z.literal('pdf').default('pdf'),
  layout: z.enum(['slides', 'notes', 'handouts']).optional(),
  perPage: z.literal([1, 2, 3, 4, 6, 9]).optional(),
  paper: z.enum(['letter', 'a4', 'legal', 'a3']).optional(),
  orientation: z.enum(['portrait', 'landscape']).optional(),
  dpi: z.number().min(36).max(600).optional(),
  // DeckCraft accepts zero-based arrays or one-based range strings such as "1-3,5".
  slides: z.union([
    z.array(slideIndex).min(1).max(1000),
    z.string().max(1000).regex(/^[1-9]\d*(?: *- *[1-9]\d*)?(?: *, *[1-9]\d*(?: *- *[1-9]\d*)?)*$/),
  ]).optional(),
  includeHidden: z.boolean().optional(),
  textLayer: z.boolean().optional(),
  frame: z.boolean().optional(),
});

export const addSlideInput = z.strictObject({
  ...target, at: slideIndex.optional(),
  layout: deckString('layout').min(1).optional(),
  title: deckString('title').optional(),
  body: deckString('body').optional(),
});

const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128).refine(value => !hasHiddenName(value), 'Command IDs cannot contain hidden characters.'),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** The engine validates command IDs and command-specific parameters after Sanaa checks the input. */
export const anyCommandInput = z.strictObject({
  ...target, steps: z.array(anyCommandStep).min(1).max(maxSteps),
}).superRefine(({ steps }, context) => {
  let invalid = false;
  for (const [index, step] of steps.entries()) {
    const issue = stepIssue(step.params);
    if (!issue) continue;
    invalid = true;
    context.addIssue({ code: 'custom', path: ['steps', index, 'params', ...issue.path], message: issue.message });
  }
  if (!invalid && bytes(steps) > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'Use at most 32 KiB of JSON for all steps together.' });
  }
});
export type AnyCommandInput = z.output<typeof anyCommandInput>;

export const deckTools = {
  'deck.inspect': { risk: 'read', command: 'document.inspect', input: inspectInput },
  'deck.export': { risk: 'write', command: 'file.export', input: exportInput },
  'deck.add_slide': { risk: 'write', command: 'slide.new', input: addSlideInput },
  'deck.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Record<string, { risk: Risk; command?: string; input: z.ZodType }>;

// Mirrors PhotoCraft's input hygiene until the shared Craft harness lands. DeckCraft supplies its own free-text keys.
const invisible = /[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const hiddenInNames = /\p{Cc}/u;
const hiddenInText = /(?![\t\n])\p{Cc}/u;
const absolute = /^\s*(?:[/\\]|[A-Za-z]:|~[^\s/\\]*(?:[/\\]|$))/;
const parent = /(?:^|[/\\])\.\.(?:[/\\]|$)/;
const link = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
const nonPathKeys = new Set([
  'text', // Literal text in slide shapes, notes and comments, or search text.
  'title', // Visible slide, chart or presentation title.
  'body', // Slide copy or formatted speaker notes.
]);

function hasHiddenName(value: string) {
  return hiddenInNames.test(value) || invisible.test(value);
}

function deckString(key: string) {
  return z.string().max(maxStepBytes).superRefine((value, context) => {
    const message = stringProblem(value, key);
    if (message) context.addIssue({ code: 'custom', message });
  });
}

function stringProblem(value: string, key: string) {
  const freeText = nonPathKeys.has(key);
  if (invisible.test(value) || (freeText ? hiddenInText : hiddenInNames).test(value)) {
    return 'Parameter values cannot contain hidden characters.';
  }
  if (!freeText && (absolute.test(value) || parent.test(value) || link.test(value))) {
    return 'Use no absolute paths, parent path segments or URLs in "' + key + '".';
  }
}

type Place = { depth: number; key: string; path: (string | number)[] };
type Issue = { path: Place['path']; message: string };

function stepIssue(params: AnyCommandStep['params']): Issue | undefined {
  const issue = parameterIssue(params, { depth: 1, key: '', path: [] });
  if (issue) return issue;
  if (bytes(params) > maxStepBytes) return { path: [], message: 'Use at most 16 KiB of JSON for one step’s parameters.' };
}

function bytes(value: unknown) {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** Check nested objects and arrays as well as top-level parameters. */
function parameterIssue(value: unknown, place: Place): Issue | undefined {
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') return issueAt(place, stringProblem(value, place.key));
  if (typeof value === 'number') return issueAt(place, numberProblem(value, place.key));
  if (typeof value !== 'object' || !isJsonContainer(value)) return issueAt(place, 'Use JSON values for parameters.');
  if (place.depth > maxDepth) return issueAt(place, 'Nest parameters no more than 8 levels deep.');
  return childIssue(value, place);
}

function isJsonContainer(value: object) {
  const prototype: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || prototype === Object.prototype || prototype === null;
}

function childIssue(value: object, place: Place): Issue | undefined {
  const entries: [string | number, unknown][] = Array.isArray(value)
    ? Array.from(value, (child: unknown, index) => [index, child])
    : Object.entries(value);
  for (const [key, child] of entries) {
    const next = { depth: place.depth + 1, key: typeof key === 'string' ? key : place.key, path: [...place.path, key] };
    if (typeof key === 'string' && hasHiddenName(key)) {
      return issueAt(next, 'Parameter names cannot contain hidden characters.');
    }
    const issue = parameterIssue(child, next);
    if (issue) return issue;
  }
}

function issueAt(place: Place, message: string | undefined) {
  return message ? { path: place.path, message } : undefined;
}

const sizeWord = /^(?:width|height|size|radius|distance|length|spread)$/i;
const scaleWord = /^(?:scale|percent|zoom)$/i;

function numberProblem(value: number, key: string) {
  if (!Number.isFinite(value)) return 'Use finite numbers for parameters.';
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_.-]+/);
  const limit = words.some(word => sizeWord.test(word)) ? 16_384 : words.some(word => scaleWord.test(word)) ? 2000 : undefined;
  if (limit !== undefined && Math.abs(value) > limit) return 'Use a value within ±' + limit + ' for "' + key + '".';
}
