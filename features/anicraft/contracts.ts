import { stepIssues, type HygienePolicy } from '@sanaa/craft/hygiene';
import { id, type Asset, type Risk } from '@sanaa/contracts';
import { z } from 'zod';

/** `id` identifies the write and its new Library asset; `assetId` identifies the source. */
const target = { id, assetId: id, stripMetadata: z.boolean().optional() };

export const animHygiene: HygienePolicy = { label: 'AniCraft', strictStrings: true, caseSensitiveText: true };
export type AnimationInspection = { assetId: string; mime: Asset['mime']; details: string };

export const inspectInput = z.strictObject({ assetId: id });

/** AniCraft uses zero-based frames in command params. The harness supplies the output path. */
const frame = z.number().int().nonnegative().optional();
const scale = z.number().positive().max(4).optional();
const background = z.boolean().optional();
const range = { from: frame, to: frame, scale };
const animation = { ...range, loop: z.union([z.boolean(), z.number().int().min(0).max(65_535)]).optional(), background };

export const exportCommands = {
  png: 'file.export_png',
  gif: 'file.export_gif',
  apng: 'file.export_apng',
  webp: 'file.export_webp',
} as const;
export type AnimationFormat = keyof typeof exportCommands | 'anicraft';
export type AnimationInput = { kind: 'project'; extension: 'png' | 'gif' | 'webp' | 'anicraft' };

export const exportInput = z.discriminatedUnion('format', [
  z.strictObject({ ...target, format: z.literal('png'), frame, scale, background }),
  z.strictObject({ ...target, format: z.literal('gif'), ...range, loop: z.boolean().optional() }),
  z.strictObject({ ...target, format: z.literal('apng'), ...animation }),
  z.strictObject({ ...target, format: z.literal('webp'), ...animation }),
]).refine(input => !('from' in input) || input.from === undefined || input.to === undefined || input.from <= input.to,
  { path: ['to'], message: 'The last frame must be at or after the first frame.' });

const maxSteps = 8;

const anyCommandStep = z.strictObject({
  command: z.string().max(128).regex(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/, 'Use a dot-separated AniCraft command ID.'),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** AniCraft checks parameter semantics. Sanaa checks shape and hygiene before approval. */
export const anyCommandInput = z.strictObject({
  ...target,
  steps: z.array(anyCommandStep).min(1).max(maxSteps),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, animHygiene)) {
    context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
  }
});

export const anicraftToolContracts = {
  'anim.inspect': { risk: 'read', input: inspectInput, command: 'doc.info' },
  'anim.export': { risk: 'write', input: exportInput, commands: exportCommands },
  'anim.run_command': { risk: 'write', input: anyCommandInput },
} as const satisfies Record<string, { risk: Risk; input: z.ZodType; command?: string; commands?: typeof exportCommands }>;
