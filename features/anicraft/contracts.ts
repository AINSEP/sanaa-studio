import { stepIssues, type HygienePolicy } from '@sanaa/craft/hygiene';
import { id, newDocumentTarget, type Asset, type Risk } from '@sanaa/contracts';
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
  webm: 'file.export_video',
} as const;
export type AnimationFormat = keyof typeof exportCommands | 'anicraft';
/** `new` starts a document with file.new; `project` opens the staged Library document. */
export type AnimationInput = { kind: 'project' | 'new'; extension: 'png' | 'gif' | 'webp' | 'webm' | 'anicraft' };

function mp4Unavailable() {
  return 'AniCraft MP4 export requires x264, which Studio does not ship. Export WebM first. On macOS, use video.transcode '
    + 'when media.ffmpeg.status reports package encoding is ready and does not report mp4: computer.';
}

export const exportInput = z.discriminatedUnion('format', [
  z.strictObject({ ...target, format: z.literal('png'), frame, scale, background }),
  z.strictObject({ ...target, format: z.literal('gif'), ...range, loop: z.boolean().optional() }),
  z.strictObject({ ...target, format: z.literal('apng'), ...animation }),
  z.strictObject({ ...target, format: z.literal('webp'), ...animation }),
  z.strictObject({ ...target, format: z.literal('webm'), ...range, audio: z.boolean().optional() }),
], { error: issue => (issue.input as { format?: string } | undefined)?.format === 'mp4' ? mp4Unavailable() : undefined }).refine(input => !('from' in input) || input.from === undefined || input.to === undefined || input.from <= input.to,
  { path: ['to'], message: 'The last frame must be at or after the first frame.' });


const anyCommandStep = z.strictObject({
  command: z.string().max(128).regex(/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/, 'Use a dot-separated AniCraft command ID.'),
  params: z.record(z.string(), z.unknown()),
});
export type AnyCommandStep = z.output<typeof anyCommandStep>;

/** The commands that read a Library video through Studio's FFmpeg. Studio stages `videoAssetId` and sets their `path`. */
export const videoImportCommands: readonly string[] = ['file.import_video', 'file.video_info'];
/** Commands that can also start FFmpeg, so they stay out of a job that has it. */
const otherVideoCommands: readonly string[] = ['layer.set_video', 'file.publish'];
const noVideoExport = 'file.export_video uses anim.export with format WebM. ' + mp4Unavailable();

type VideoRequest = { steps: readonly AnyCommandStep[]; videoAssetId?: string };
type Issue = { path: (string | number)[]; message: string };

function stepVideoIssue({ command, params }: AnyCommandStep, importing: boolean): string | undefined {
  if (params.ffmpeg !== undefined) return 'Studio chooses FFmpeg itself; remove the ffmpeg parameter.';
  if (command === 'file.export_video') return noVideoExport;
  if (videoImportCommands.includes(command)) return importParamIssue(params);
  if (importing && otherVideoCommands.includes(command)) return 'Run ' + command + ' in a job of its own, without a video import.';
  return undefined;
}

function importParamIssue({ path, mode }: AnyCommandStep['params']) {
  if (path !== undefined) return 'Name the video with videoAssetId; Studio fills in path.';
  if (mode === 'reference') return 'Reference mode links to a file on this computer, which a saved document cannot carry. Use mode "frames".';
  return undefined;
}

function videoIssues({ steps, videoAssetId }: VideoRequest): Issue[] {
  const importing = steps.some(step => videoImportCommands.includes(step.command));
  const issues = steps.flatMap((step, index) => {
    const message = stepVideoIssue(step, importing);
    return message ? [{ path: ['steps', index], message }] : [];
  });
  const asset = videoAssetIssue(importing, videoAssetId);
  return asset ? [...issues, { path: ['videoAssetId'], message: asset }] : issues;
}

function videoAssetIssue(importing: boolean, videoAssetId: string | undefined) {
  if (importing && !videoAssetId) return videoImportCommands.join(' and ') + ' need videoAssetId, a video in the Library.';
  if (!importing && videoAssetId) return 'videoAssetId is only for ' + videoImportCommands.join(' and ') + '.';
  return undefined;
}

/** AniCraft checks parameter semantics. Sanaa checks shape, hygiene and the video rules before launch. */
export const anyCommandInput = z.strictObject({
  ...target,
  videoAssetId: id.optional(),
  steps: z.array(anyCommandStep).min(1),
}).superRefine((input, context) => {
  const hygiene = stepIssues(input.steps, animHygiene).map(issue => ({ path: ['steps', ...issue.path], message: issue.message }));
  for (const issue of [...hygiene, ...videoIssues(input)]) context.addIssue({ code: 'custom', ...issue });
});

function createStepIssue(step: AnyCommandStep): string | undefined {
  if (videoImportCommands.includes(step.command)) {
    return step.command + ' needs a video from the Library: create the document first, then run it with anim.run_command.';
  }
  return stepVideoIssue(step, false);
}

const side = z.number().int().positive().max(8192).optional();

/** A new document: AniCraft's file.new settings, then optionally the first commands to run on it. */
export const createInput = z.strictObject({
  ...newDocumentTarget,
  width: side,
  height: side,
  fps: z.number().positive().max(120).optional(),
  steps: z.array(anyCommandStep).optional(),
}).superRefine(({ steps = [] }, context) => {
  const hygiene = stepIssues(steps, animHygiene).map(issue => ({ path: ['steps', ...issue.path], message: issue.message }));
  const video = steps.flatMap((step, index) => {
    const message = createStepIssue(step);
    return message ? [{ path: ['steps', index], message }] : [];
  });
  for (const issue of [...hygiene, ...video]) context.addIssue({ code: 'custom', ...issue });
});

export const anicraftToolContracts = {
  'anim.inspect': { risk: 'read', input: inspectInput, command: 'doc.info' },
  'anim.export': { risk: 'write', input: exportInput, commands: exportCommands },
  'anim.run_command': { risk: 'write', input: anyCommandInput },
  'anim.create': { risk: 'write', input: createInput, command: 'file.new' },
} as const satisfies Record<string, { risk: Risk; input: z.ZodType; command?: string; commands?: typeof exportCommands }>;
