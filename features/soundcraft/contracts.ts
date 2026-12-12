import { id, type Risk } from '@sanaa/contracts';
import { fieldProblem, stepIssues } from '@sanaa/craft/hygiene';
import { z } from 'zod';

const target = { id, assetId: id, stripMetadata: z.boolean().optional() };
const engineId = z.number().int().nonnegative();
const exportFormat = z.enum(['wav', 'aiff', 'flac']);
export type SoundFormat = z.output<typeof exportFormat>;

export const soundHygiene = { label: 'SoundCraft', strictStrings: true, caseSensitiveText: true };
const reference = z.string().min(1).superRefine((value, context) => {
  const message = value.trim() ? fieldProblem(value) : 'Enter a non-blank reference.';
  if (message) context.addIssue({ code: 'custom', message });
});
/** SoundCraft positions are sample counts, seconds or time strings interpreted in the active session. */
const position = z.union([z.number().int(), z.strictObject({ seconds: z.number() }), reference]);
const edges = { start: position.optional(), end: position.optional() };

export const inspectInput = z.strictObject({ assetId: id, detail: z.enum(['summary', 'full']).optional() });

export const trimInput = z.strictObject({ ...target, clip: engineId, ...edges })
  .refine(({ start, end }) => start !== undefined || end !== undefined, 'Set the start, the end, or both.');

const track = z.union([engineId, reference]);
const mixTarget = { ...target, tracks: z.array(track).min(1).optional() };
export const mixInput = z.union([
  z.strictObject({ ...mixTarget, db: z.number().min(-144).max(12) }),
  z.strictObject({ ...mixTarget, delta_db: z.number() }),
]);

/** Sanaa provides the bounce path from staging. */
export const exportInput = z.strictObject({
  ...target, ...edges, format: exportFormat,
  bit_depth: z.union([z.literal(16), z.literal(24), z.enum(['16', '24', '32f'])]).optional(),
  source: reference.optional(), normalize: z.boolean().optional(), dither: z.boolean().optional(), fold_down: z.literal('stereo').optional(),
});

const maxSteps = 8;
const anyCommandStep = z.strictObject({
  command: z.string().min(1).max(128),
  params: z.record(z.string(), z.unknown()),
});

/** Catalog steps run in order. The engine validates command IDs and command-specific parameters. */
export const anyCommandInput = z.strictObject({
  ...target, steps: z.array(anyCommandStep).min(1).max(maxSteps), format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, soundHygiene)) {
    context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
  }
});

export type SoundEdit = { exportParams?: Record<string, unknown> };
export type SoundInspect = Pick<z.output<typeof inspectInput>, 'detail'>;

export const soundToolContracts = {
  'sound.inspect': { input: inspectInput, risk: 'read', command: 'session.inspect' },
  'sound.trim': { input: trimInput, risk: 'write', command: 'edit.trim_clip' },
  'sound.mix': { input: mixInput, risk: 'write', command: 'mix.volume' },
  'sound.export': { input: exportInput, risk: 'write', command: 'file.bounce_mix' },
  'sound.run_command': { input: anyCommandInput, risk: 'write' },
} as const satisfies Record<string, { input: z.ZodType; risk: Risk; command?: string }>;
