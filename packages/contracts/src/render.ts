import { studioLimits } from './studio-limits.js';
import { z } from 'zod';
import { captionCues } from './captions.js';
import { rationalTime } from './project.js';
import { id, label } from './tools.js';

export const renderPresets = {
  'landscape-1080p': { width: 1920, height: 1080, description: 'Widescreen 1080p' },
  'landscape-720p': { width: 1280, height: 720, description: 'Widescreen 720p' },
  'vertical-1080p': { width: 1080, height: 1920, description: 'Vertical 1080p for short-form video' },
  'square-1080p': { width: 1080, height: 1080, description: 'Square 1080p' },
} as const;
export type RenderPresetId = keyof typeof renderPresets;
export const renderPresetId = z.enum(Object.keys(renderPresets) as RenderPresetId[]);
const timing = { start: rationalTime, duration: rationalTime };
export const renderSegment = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('gap'), ...timing }),
  z.strictObject({ kind: z.literal('clip'), assetId: id, sourceStart: rationalTime, ...timing }),
]);
export const renderPlan = z.strictObject({
  projectId: id, revision: z.number().int().nonnegative(), preset: renderPresetId, fps: z.number().positive().max(1000),
  duration: rationalTime, video: z.array(renderSegment).min(1).max(studioLimits.renderSegments),
  audio: z.array(z.array(renderSegment).max(studioLimits.renderSegments)).max(studioLimits.projectTracks), captions: captionCues, burnCaptions: z.boolean(),
  /** The project's name, and the file name the caller asked for; the render is named after one of them. */
  title: z.string().max(160).optional(), fileName: label.optional(),
});
export type RenderPlan = z.infer<typeof renderPlan>;
export type RenderSegment = z.infer<typeof renderSegment>;
