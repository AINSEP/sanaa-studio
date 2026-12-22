import { studioLimits } from '@sanaa/contracts';
import { stepIssues, type HygienePolicy } from '@sanaa/craft/hygiene';
import { id, type Asset } from '@sanaa/contracts';
import { z } from 'zod';

// Sanaa stages Library assets and chooses all output paths. The write ID names the new result.
const privacy = { stripMetadata: z.boolean().optional() };
const target = { id, assetId: id, ...privacy };
const seconds = z.number().nonnegative();
const timeRange = { startSeconds: seconds, endSeconds: seconds };
const increasing = ({ startSeconds, endSeconds }: { startSeconds: number; endSeconds: number }) => endSeconds > startSeconds;
const rangeError = { path: ['endSeconds'], message: 'The end must be after the start.' };

/** Single-file video formats from file.exportMedia. */
export const exportFormat = z.enum(['h264', 'prores', 'dnxhr', 'mjpeg']);
export type FilmFormat = z.output<typeof exportFormat>;
export type FilmInput = { kind: 'video' | 'project'; extension: 'mp4' | 'mov' };
const uint32 = z.number().int().positive().max(0xffff_ffff);
const side = uint32.max(8192);
const encoding = {
  format: exportFormat,
  width: side.optional(),
  height: side.optional(),
  fps: z.number().positive().optional(),
  bitrateKbps: uint32.optional(),
  quality: z.number().int().min(0).max(100).optional(),
  audio: z.boolean().optional(),
};

export const filmHygiene: HygienePolicy = { label: 'FilmCraft', strictStrings: true, caseSensitiveText: true };
export type FilmInspection = { assetId: string; mime: Asset['mime']; details: string };

export const inspectInput = z.strictObject({ assetId: id });
export const trimInput = z.strictObject({ ...target, ...timeRange, format: exportFormat.optional() }).refine(increasing, rangeError);
/** Import the sources in this order, then put their FilmCraft item IDs in file.newSequenceFromClip's items. */
export const concatInput = z.strictObject({ id, ...privacy, assetIds: z.array(id).min(2).max(studioLimits.concatClips), format: exportFormat.optional() });
export const transcodeInput = z.strictObject({ ...target, ...encoding });

const sequenceExport = { ...target, ...encoding, sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional() };
export const exportInput = z.union([
  z.strictObject({ ...sequenceExport, range: z.enum(['entire', 'inOut', 'workArea']).optional() }),
  z.strictObject({ ...sequenceExport, range: z.literal('custom'), ...timeRange }).refine(increasing, rangeError),
]);

export const maxSteps = 8;
const anyCommandStep = z.strictObject({ command: z.string().min(1).max(128), params: z.record(z.string(), z.unknown()) });
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** FilmCraft validates command parameters after Sanaa's input checks. Steps use PhotoCraft's command/params shape. */
export const runCommandInput = z.strictObject({
  ...target, steps: z.array(anyCommandStep).min(1).max(maxSteps), format: exportFormat.optional(),
}).superRefine(({ steps }, context) => {
  for (const issue of stepIssues(steps, filmHygiene)) {
    context.addIssue({ code: 'custom', path: ['steps', ...issue.path], message: issue.message });
  }
});
export type RunCommandInput = z.output<typeof runCommandInput>;

const stageVideo = ['file.import', 'file.newSequenceFromClip'] as const;
const render = 'file.exportMedia';

/** Tool risks, input schemas and the engine commands used by each built-in plan. */
export const filmToolContracts = {
  'film.inspect': { risk: 'read', input: inspectInput, commands: ['file.mediaPropertiesFile'] },
  'film.trim': { risk: 'write', input: trimInput, commands: [...stageVideo, render] },
  'film.concat': { risk: 'write', input: concatInput, commands: [...stageVideo, render] },
  'film.transcode': { risk: 'write', input: transcodeInput, commands: [...stageVideo, render] },
  'film.export': { risk: 'write', input: exportInput, commands: [render] },
  'film.run_command': { risk: 'write', input: runCommandInput, commands: [...stageVideo, render] },
} as const;
