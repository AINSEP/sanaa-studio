import { id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import { fieldProblem, stepIssues } from '@sanaa/craft/hygiene';

const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
const index = z.number().int().nonnegative();
export const exportFormat = z.enum(['svg', 'png', 'pdf']);

export const inspectInput = z.strictObject({
  assetId: id,
  depth: index.optional(),
  childLimit: index.optional(),
  ids: z.array(index).max(10_000).optional(),
  kind: z.string().min(1).max(64)
    .refine(value => !fieldProblem(value), 'Use a visible node kind without a path or URL.').optional(),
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

const commandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});
export const vectorHygiene = { label: 'VectorCraft', strictStrings: true, caseSensitiveText: true };

export const runCommandInput = z.strictObject({
  ...target, steps: z.array(commandStep).min(1).max(8), format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, vectorHygiene)) context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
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

export type VectorInspect = Omit<z.output<typeof inspectInput>, 'assetId'>;
export type VectorEdit = {
  options: ExportOptions<z.output<typeof exportInput>>;
  steps: z.output<typeof runCommandInput>['steps'];
};

type ExportOptions<Input> = Input extends unknown ? Omit<Input, 'assetId' | 'id' | 'stripMetadata'> : never;
