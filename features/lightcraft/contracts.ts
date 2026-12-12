import { stepIssues } from '@sanaa/craft/hygiene';
import { craftRasterLimits, id, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** Engine photo IDs and output paths come from staging. The caller supplies Library and job UUIDs. */
const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
export const inspectInput = z.strictObject({ assetId: id });

const level = z.number().min(-100).max(100).optional();
const developValues = z.strictObject({
  'light.exposure': z.number().min(-5).max(5).optional(),
  'light.contrast': level,
  'light.highlights': level,
  'light.shadows': level,
  'light.whites': level,
  'light.blacks': level,
  'color.vibrance': level,
  'color.saturation': level,
}).refine(values => Object.values(values).some(value => value !== undefined), 'Set at least one develop control.');
export const applyInput = z.strictObject({ ...target, values: developValues });

/** The image formats shared with PhotoCraft's Library publishing path. */
export const exportFormat = z.enum(['png', 'jpeg', 'webp']);
export type LightFormat = z.output<typeof exportFormat>;
export type LightInspection = { assetId: string; mime: string; width: number; height: number };
export const exportInput = z.strictObject({
  ...target,
  format: exportFormat,
  quality: z.number().int().min(1).max(100).optional(),
  /** Zero is LightCraft's full-size option. The harness checks the rendered image's size. */
  longEdge: z.number().int().min(0).max(craftRasterLimits.side).optional(),
});

export const maxSteps = 8;
const commandStep = z.strictObject({
  command: z.string().min(1).max(128), params: z.record(z.string(), z.json()),
});
export const lightHygiene = { label: 'LightCraft', caseSensitiveText: true, additionalSizeKeys: new Set(['edge']) };

export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(commandStep).min(1).max(maxSteps),
  format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, lightHygiene)) {
    context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
  }
});

/** The typed commands take a safe subset of the catalog parameters. Catalog steps supply their own command IDs. */
export const lightcraftToolContracts = {
  'light.inspect': { command: 'photo.inspect', risk: 'read', input: inspectInput },
  'light.apply': { command: 'develop.set', risk: 'write', input: applyInput, approvalLabel: 'Apply photo adjustments' },
  'light.export': { command: 'app.export', risk: 'write', input: exportInput, approvalLabel: 'Export a photo' },
  'light.run_command': { risk: 'write', input: anyCommandInput, approvalLabel: 'Run a LightCraft command' },
} as const satisfies Record<string, { command?: string; risk: Risk; input: z.ZodType; approvalLabel?: string }>;
