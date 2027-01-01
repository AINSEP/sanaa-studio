import { exampleId, id, type ModuleAsset, type Tool } from '@sanaa/contracts';
import { z } from 'zod';
import { fieldProblem, stepIssues } from '@sanaa/craft/hygiene';

const selector = z.string().min(1).max(256)
  .refine(value => !fieldProblem(value), 'Use a name or identifier without hidden characters or host paths.');
const graph = z.union([z.number().int().nonnegative(), selector]).optional();

const importedAs = z.object({ originalExtension: z.string() });
/** The format of a Library package. One renamed without its extension keeps that of the file it was imported from. */
export function packageExtension({ name, provenance, importReceipt }: Pick<ModuleAsset, 'name' | 'provenance' | 'importReceipt'>): 'sbs' | 'mcraft' {
  const original = importedAs.safeParse(provenance?.params).data?.originalExtension;
  const known = [name, original, importReceipt?.name].find(file => /\.(?:sbs|mcraft)$/i.test(file ?? ''));
  return known?.toLowerCase().endsWith('.sbs') ? 'sbs' : 'mcraft';
}

/** The adapter supplies staging paths. Tool callers refer to Library assets and graphs by ID or name. */
export const inspectInput = z.strictObject({ assetId: id, graph });

/** `file.new` creates a material graph in its own package from an engine template. */
const pixels = z.number().int().min(16).max(8192);
const graphSide = pixels.refine(value => Number.isInteger(Math.log2(value)), 'Graph sizes must be powers of two.');
export const generateInput = z.strictObject({
  id,
  stripMetadata: z.boolean().optional(),
  template: z.enum(['empty', 'pbr', 'atomics']),
  name: selector.optional(),
  size: graphSide.optional(),
  height: graphSide.optional(),
});

/** `file.export` describes these bake options. Headless MCP takes them through `outputs_export`. */
const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
export const exportInput = z.strictObject({
  ...target,
  graph,
  format: z.enum(['png', 'jpg', 'tga', 'bmp', 'webp', 'exr', 'hdr']).optional(),
  depth: z.literal([8, 16, 32]).optional(),
  size: z.union([pixels, z.tuple([pixels, pixels])]).optional(),
  outputs: z.array(selector).min(1).optional(),
  colorSpaces: z.record(selector, z.enum(['srgb', 'linear', 'raw'])).optional(),
});

// Graph comments store this field literally.
export const materialHygiene = { label: 'MaterialCraft', strictStrings: true, caseSensitiveText: true, revertTool: 'material.document.revert' };

export const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** The engine validates command IDs and their parameters. These checks apply before launch. */
export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(anyCommandStep).min(1),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, materialHygiene)) context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
});
export type AnyCommandInput = z.output<typeof anyCommandInput>;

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

export type MaterialInspect = Omit<z.output<typeof inspectInput>, 'assetId'>;
export type MaterialEdit =
  | { kind: 'generate'; settings: Omit<z.output<typeof generateInput>, 'id' | 'stripMetadata'> }
  | { kind: 'bake'; settings: Omit<z.output<typeof exportInput>, 'id' | 'assetId' | 'stripMetadata'> & { format: 'png' | 'jpg' | 'webp' } }
  | { kind: 'edit'; steps: AnyCommandInput['steps'] }
  /** A rendered picture of the material, which only the editor page's tools ask for. */
  | { kind: 'preview' };
