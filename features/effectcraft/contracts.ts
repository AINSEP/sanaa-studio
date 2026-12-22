import { id, type Risk } from '@sanaa/contracts';
import { parameterIssues, stepIssues } from '@sanaa/craft/hygiene';
import { z } from 'zod';

// The catalog documents `text` as literal layer content. Names and selectors get path checks.
export const effectHygiene = { label: 'EffectCraft', strictStrings: true, caseSensitiveText: true };
const safeString = z.string().max(160);
function checkParams(params: Record<string, unknown>, context: z.RefinementCtx) {
  for (const issue of parameterIssues(params, effectHygiene)) context.addIssue({ code: 'custom', ...issue });
}
const selector = z.union([z.number().int().positive(), safeString.min(1)]);

/** The output asset ID and the source Library video ID. The host supplies the staged file paths. */
const videoTarget = { id, assetId: id, stripMetadata: z.boolean().optional() };
export const exportFormat = z.enum(['h264', 'hevc', 'av1', 'prores', 'webm']);

export const listInput = z.strictObject({ filter: safeString.optional() }).superRefine(checkParams);
/** Effect setting values by the setting IDs `effect.list` reports; the engine's own names and ranges are checked when the job runs. */
const settings = z.record(z.string().min(1).max(64), z.union([z.number(), z.boolean(), safeString, z.array(z.number()).max(4)]));
export const applyInput = z.strictObject({
  ...videoTarget,
  settings: settings.optional(),
  effect: safeString.min(1),
  layers: z.array(selector).min(1).max(64).optional(),
}).superRefine(({ effect, layers, settings }, context) => checkParams({ effect, ...layers && { layers }, ...settings && { settings } }, context));
const renderOptions = z.strictObject({
  comp: selector.optional(),
  resolution: z.enum(['full', 'half', 'third', 'quarter']).optional(),
  audio: z.enum(['auto', 'on', 'off']).optional(),
});

export const exportInput = renderOptions.extend({ ...videoTarget, format: exportFormat.default('h264') }).superRefine(({ comp }, context) => checkParams(comp === undefined ? {} : { comp }, context));

export const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

export const runCommandInput = z.strictObject({
  ...videoTarget,
  steps: z.array(anyCommandStep).min(1).max(8),
  format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, effectHygiene)) context.addIssue({ code: 'custom', ...issue, path: ['steps', ...issue.path] });
});

export const effectToolContracts = {
  'effect.list': { risk: 'read', input: listInput, commands: ['effect.list'] },
  'effect.apply': { risk: 'write', input: applyInput, commands: ['effect.apply'] },
  'effect.export': { risk: 'write', input: exportInput, commands: ['renderQueue.add', 'renderQueue.render'] },
  'effect.run_command': { risk: 'write', input: runCommandInput },
} as const satisfies Record<string, { risk: Risk; input: z.ZodType; commands?: readonly string[] }>;

export type EffectEdit = z.output<typeof renderOptions>;
export type EffectRead = z.output<typeof listInput>;
export type EffectInspection = { effects: string };
export type EffectFormat = z.output<typeof exportFormat>;
export const effectFormats = {
  h264: { extension: 'mp4', mime: 'video/mp4' },
  hevc: { extension: 'mp4', mime: 'video/mp4' },
  av1: { extension: 'mp4', mime: 'video/mp4' },
  prores: { extension: 'mov', mime: 'video/quicktime' },
  webm: { extension: 'webm', mime: 'video/webm' },
} as const satisfies Record<EffectFormat, { extension: string; mime: string }>;
