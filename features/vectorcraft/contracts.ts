import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

const target = { id, assetId: id };
const index = z.number().int().nonnegative();
export const exportFormat = z.enum(['svg', 'png', 'pdf']);

export const inspectInput = z.strictObject({
  assetId: id,
  depth: index.optional(),
  childLimit: index.optional(),
  ids: z.array(index).max(10_000).optional(),
  kind: z.string().min(1).max(64)
    .refine(value => !hiddenName(value) && !pathLike(value), 'Use a visible node kind without a path or URL.').optional(),
  limit: index.optional(),
  offset: index.optional(),
});

/** Convert opens the Library asset and exports a copy in the requested format. */
export const convertInput = z.strictObject({ ...target, format: exportFormat, artboard: index.optional() });

const exportTarget = { ...target, artboard: index.optional(), includeArtboardFill: z.boolean().optional() };
export const exportInput = z.discriminatedUnion('format', [
  z.strictObject({
    ...exportTarget, format: z.literal('svg'),
    outlineText: z.boolean().optional(),
    decimals: z.number().int().min(1).max(7).optional(),
  }),
  z.strictObject({
    ...exportTarget, format: z.literal('png'),
    scale: z.number().min(0.01).max(64).optional(),
    background: z.union([z.enum(['transparent', 'white', 'black']), z.string().regex(/^#[\da-f]{6}$/i)]).optional(),
  }),
  z.strictObject({ ...exportTarget, format: z.literal('pdf') }),
]);

const maxSteps = 8;
const maxStepBytes = 16 * 1024;
const maxStepsBytes = 32 * 1024;
const maxDepth = 8;
const commandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});

export const runCommandInput = z.strictObject({
  ...target, steps: z.array(commandStep).min(1).max(maxSteps), format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  let bytes = 0;
  for (const [index, step] of steps.entries()) {
    const issue = stepIssue(step);
    if (issue) {
      context.addIssue({ code: 'custom', path: ['steps', index, ...issue.path], message: 'Step ' + (index + 1) + ' ' + issue.message });
      continue;
    }
    bytes += jsonBytes(step);
  }
  // A JSON array adds two brackets and one comma between steps.
  if (bytes + steps.length + 1 > maxStepsBytes) {
    context.addIssue({ code: 'custom', path: ['steps'], message: 'The steps together exceed 32 KiB.' });
  }
});

const openDocument = 'document.open';
const exportDocument = 'document.export';
export const vectorToolContracts = {
  'vector.inspect': { risk: 'read', input: inspectInput, commands: [openDocument, 'document.inspect'] },
  'vector.convert': { risk: 'write', input: convertInput, commands: [openDocument, exportDocument] },
  'vector.export': { risk: 'write', input: exportInput, commands: [openDocument, exportDocument] },
  // The engine resolves the caller's step IDs between opening the source and exporting the result.
  'vector.run_command': { risk: 'write', input: runCommandInput, commands: [openDocument, exportDocument] },
} as const satisfies Record<string, { risk: Risk; input: z.ZodType; commands: readonly string[] }>;

type CommandStep = z.output<typeof commandStep>;
type Issue = { path: (string | number)[]; message: string };
type Place = { depth: number; key: string; path: Issue['path'] };

const hiddenInValue = /(?![\t\n])\p{Cc}|[\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u;
const absolutePath = /^\s*(?:\/|\\\\|[A-Za-z]:[\\/]|~[^\s/\\]*(?:[/\\]|$))/;
const parentSegment = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
const url = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:file|https?|ftps?|sftp|smb|afp|nfs|data|blob|javascript|vbscript|jar|mailto|ws|wss):(?=\S)/i;
const sizeWord = /\b(?:width|height|size|radius|distance|length|spread)\b/i;
const scaleWord = /\b(?:scale|percent|zoom)\b/i;
const encoder = new TextEncoder();

function hiddenName(value: string) { return /[\t\n]/.test(value) || hiddenInValue.test(value); }
function pathLike(value: string) { return absolutePath.test(value) || parentSegment.test(value) || url.test(value); }
function jsonBytes(value: unknown) { return encoder.encode(JSON.stringify(value)).length; }

function stepIssue(step: CommandStep): Issue | undefined {
  if (hiddenName(step.command)) return { path: ['command'], message: 'has hidden or control characters in its ID.' };
  const issue = parameterIssue(step.params, { depth: 1, key: '', path: ['params'] });
  if (issue) return issue;
  if (jsonBytes(step.params) > maxStepBytes) return { path: ['params'], message: 'has more than 16 KiB of parameters.' };
}

function parameterIssue(value: unknown, place: Place): Issue | undefined {
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') return stringIssue(value, place);
  if (typeof value === 'number') return numberIssue(value, place);
  if (typeof value !== 'object') return { path: place.path, message: 'contains a value outside JSON.' };
  if (place.depth > maxDepth) return { path: place.path, message: 'nests parameters more than 8 levels deep.' };
  if (Array.isArray(value)) {
    return childIssue(value.entries(), place);
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return { path: place.path, message: 'contains a value outside JSON.' };
  return childIssue(Object.entries(value), place);
}

function childIssue(entries: Iterable<[string | number, unknown]>, place: Place): Issue | undefined {
  for (const [key, value] of entries) {
    const path = [...place.path, key];
    if (typeof key === 'string' && hiddenName(key)) return { path, message: 'has hidden or control characters in a parameter name.' };
    const issue = parameterIssue(value, { depth: place.depth + 1, key: typeof key === 'number' ? place.key : key, path });
    if (issue) return issue;
  }
}

function stringIssue(value: string, { key, path }: Place): Issue | undefined {
  if (hiddenInValue.test(value)) return { path, message: 'has hidden or control characters in a parameter.' };
  // text.create uses text for the words drawn in the document.
  if (key !== 'text' && pathLike(value)) return { path, message: 'passes a path or URL in "' + key + '".' };
}

function numberIssue(value: number, { key, path }: Place): Issue | undefined {
  if (!Number.isFinite(value)) return { path, message: 'contains a number outside JSON.' };
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/_/g, ' ');
  const limit = sizeWord.test(words) ? 16_384 : scaleWord.test(words) ? 2_000 : Infinity;
  if (Math.abs(value) > limit) return { path, message: 'sets "' + key + '" beyond the limit of ' + limit + '.' };
}
