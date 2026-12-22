import { designDocuments, id, isNativeCraftAsset, Refusal, type ModuleAsset, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import { stepIssues } from '@sanaa/craft/hygiene';

/** Writes use a fresh ID for the result. The host stages the Library source and chooses the output path. */
const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
export const inspectInput = z.strictObject({ assetId: id });

/** file.exportPdf uses 1-based positions. Omitting pages exports the full document. */
const pdfPages = z.union([
  z.array(z.number().int().positive()).min(1).max(256),
  z.string().max(512).regex(/^[1-9][0-9]*(?:-[1-9][0-9]*)?(?:,[1-9][0-9]*(?:-[1-9][0-9]*)?)*$/),
]);

export const exportInput = z.strictObject({
  ...target,
  format: z.literal('pdf'),
  pages: pdfPages.optional(),
  standard: z.enum(['none', 'x4', 'x1a', 'a2b']).optional(),
  bleed: z.boolean().optional(),
  spreads: z.boolean().optional(),
  tagged: z.boolean().optional(),
  compressImages: z.boolean().optional(),
});

/** file.open detects the source format. file.saveAs picks the target format by the host's output extension. */
export const convertInput = z.discriminatedUnion('format', [
  z.strictObject({ ...target, format: z.literal('designcraft') }),
  z.strictObject({ ...target, format: z.literal('idml'), allowLoss: z.boolean().optional() }),
]);

/** Strings are path-checked except literal story content under text. */
export const designHygiene = { label: 'DesignCraft', strictStrings: true, caseSensitiveText: true };
const commandStep = z.strictObject({
  command: z.string().min(1).max(128).regex(/^[A-Za-z][A-Za-z0-9.]*$/),
  params: z.record(z.string(), z.unknown()),
});

export const runCommandInput = z.strictObject({ ...target, steps: z.array(commandStep).min(1).max(8, { abort: true }) })
  .superRefine(({ steps }, context) => {
    for (const issue of stepIssues(steps, designHygiene)) {
      context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
    }
  });

const open = 'file.open';
const save = 'file.saveAs';

export const designToolContracts = {
  'design.inspect': { risk: 'read', input: inspectInput, commands: { open, inspect: 'document.inspect' } },
  'design.export': { risk: 'write', input: exportInput, commands: { open, export: 'file.exportPdf' } },
  'design.convert': { risk: 'write', input: convertInput, commands: { open, save } },
  'design.run_command': { risk: 'write', input: runCommandInput, commands: { open, save } },
} satisfies Record<string, { risk: Risk; input: z.ZodType; commands: Record<string, string> }>;

export type DesignCraftEdit = 'export' | 'convert' | 'run_command';
/** `png` is page pictures, which only the editor page's tools ask for. */
export type DesignCraftFormat = z.output<typeof exportInput>['format'] | z.output<typeof convertInput>['format'] | 'png';
export type DesignCraftInspect = z.output<typeof inspectInput>;

const sourceExtensions = new Map<string, string>(Object.entries({ ...designDocuments }));

export function designSourceExtension(source: ModuleAsset): string {
  if (isNativeCraftAsset(source, 'designcraft')) return 'designcraft';
  const extension = sourceExtensions.get(source.mime);
  if (!extension) throw new Refusal('invalid_input', 'Choose a Library file that DesignCraft can open.');
  return extension;
}
