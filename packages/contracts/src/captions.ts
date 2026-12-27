import { z } from 'zod';
import { id } from './tools.js';
import { sanaaMetadata, type ProjectMetadata } from './project.js';

export const captionKind = z.enum(['srt', 'vtt']);
export type CaptionKind = z.infer<typeof captionKind>;
export const captionPcmRate = 16_000;
export const captionTextLimit = 1024 ** 2;
export const captionCueLimit = 5000;
export const captionTimeLimit = 999 * 3600000;
const milliseconds = z.number().int().min(0).max(captionTimeLimit);
const blank = (line: string) => [...line].every(character => character === ' ' || character === '\t');
const plainCaptionText = (text: string) => {
  if (text.includes('\r') || text.includes('\0') || text.includes('{\\')) return false;
  const lines = text.split('\n');
  return !lines.some((line, index) => index > 0 && index < lines.length - 1 && blank(line));
};
export const captionCue = z.strictObject({
  startMs: milliseconds, endMs: milliseconds,
  text: z.string().trim().min(1).max(10_000).refine(plainCaptionText),
}).refine(cue => cue.endMs > cue.startMs);
export const captionCues = z.array(captionCue).max(captionCueLimit);
export const captionTrack = z.strictObject({ version: z.literal(1), cues: captionCues });
export type CaptionCue = z.infer<typeof captionCue>;

export function projectCaptionData(metadata: ProjectMetadata) {
  const local = sanaaMetadata(metadata);
  return Object.hasOwn(local, 'captions') ? local.captions : undefined;
}

export function orderedCues(cues: CaptionCue[]) {
  return [...cues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

export const captionGenerationInput = z.strictObject({
  id, revision: z.number().int().nonnegative(), jobId: id, replace: z.literal(true).optional(),
});
export const captionGenerationStatus = z.strictObject({
  available: z.boolean(), reason: z.enum(['unavailable', 'permission']).optional(),
});
export const captionGenerationResult = z.strictObject({
  cues: captionCues, savedRevision: z.number().int().nonnegative().nullable(), failedPieces: z.number().int().nonnegative(),
});
export type CaptionGenerationInput = z.infer<typeof captionGenerationInput>;
export type CaptionGenerationStatus = z.infer<typeof captionGenerationStatus>;
export type CaptionGenerationResult = z.infer<typeof captionGenerationResult>;
