import { figDocuments, id, isNativeCraftAsset, Refusal, type ModuleAsset, type Risk } from '@sanaa/contracts';
import { z } from 'zod';
import { stepIssues } from '@sanaa/craft/hygiene';
import type { figcraftManifest } from './manifest.js';

// Library IDs let the harness select the staged input and output. Callers supply no filesystem paths.
const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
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
  strict: z.boolean().describe('Fail on conversion loss. Available for figcraft, fig and penpot output.').default(false),
}).superRefine(({ format, strict }, context) => {
  if (strict && !['figcraft', 'fig', 'penpot'].includes(format)) {
    context.addIssue({ code: 'custom', path: ['strict'], message: 'Strict conversion requires figcraft, fig or penpot output.' });
  }
});

/** Strings are path-checked except literal layer content under text or characters. */
export const figHygiene = { label: 'FigCraft', strictStrings: true, caseSensitiveText: true, nonPathKeys: new Set(['characters']) };
const commandStep = z.strictObject({ command: z.string().min(1).max(128), params: z.record(z.string(), z.unknown()) });

export const anyCommandInput = z.strictObject({ ...target, steps: z.array(commandStep).min(1).max(8, { abort: true }) })
  .superRefine(({ steps }, context) => {
    for (const issue of stepIssues(steps, figHygiene)) {
      context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
    }
  });

type ToolContract = { risk: Risk; input: z.ZodType; commands?: readonly string[] };

export const figcraftToolContracts = {
  'fig.inspect': { risk: 'read', input: inspectInput, commands: ['inspect.designContext'] },
  'fig.export': { risk: 'write', input: exportInput, commands: ['file.export'] },
  'fig.convert': { risk: 'write', input: convertInput, commands: ['file.open', 'file.saveAs', 'file.export'] },
  'fig.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Partial<Record<(typeof figcraftManifest.tools)[number], ToolContract>>;

export type FigCraftEdit = 'export' | 'convert' | 'run_command';
export type FigCraftFormat = z.output<typeof exportInput>['format'] | z.output<typeof convertInput>['format'];
export type FigCraftInspect = z.output<typeof inspectInput>;

const sourceExtensions = new Map<string, string>(Object.entries({ ...figDocuments, 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }));

export function figSourceExtension(source: ModuleAsset): string {
  if (isNativeCraftAsset(source, 'figcraft')) return 'figcraft';
  const extension = sourceExtensions.get(source.mime);
  if (!extension) throw new Refusal('invalid_input', 'Choose a Library file that FigCraft can open.');
  return extension;
}
