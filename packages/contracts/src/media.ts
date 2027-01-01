import { captionGenerationResult } from './captions.js';
import { studioLimits } from './studio-limits.js';
import { renderPlan } from './render.js';
import { z } from 'zod';
import { id, json, label, Refusal, refusalCode } from './tools.js';

// Only fixed Studio diagnostics belong here. A general refusal can include input.
export class FFmpegFailure extends Refusal {}

export const rasterMime = z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);
export const figDocuments = {
  'application/x-figma': 'fig', 'application/x-penpot': 'penpot', 'application/json': 'json',
} as const;
/** A layered photo document. Stored and served as is; Studio shows the picture inside the file, or an icon. */
export const psdMime = 'image/vnd.adobe.photoshop';
export const designDocuments = { 'application/vnd.adobe.indesign-idml-package': 'idml' } as const;
export const craftInterchange = { ...figDocuments, ...designDocuments, 'application/xml': 'xml' } as const;
export const pptxMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const acceptedMime = z.enum([...rasterMime.options, 'video/mp4', 'video/quicktime', 'video/webm',
  'audio/mpeg', 'audio/wav', 'audio/flac', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/aiff',
  'image/svg+xml', 'image/gif', 'application/pdf', pptxMime, psdMime,
  ...Object.keys(craftInterchange) as (keyof typeof craftInterchange)[], 'application/vnd.otio+json', 'application/x-craft-project', 'application/x-subrip']);
/** The project files each Craft engine writes. */
const projectExtensions: Readonly<Record<string, readonly string[]>> = {
  photocraft: ['.pcraft'], vectorcraft: ['.vectorcraft'], soundcraft: ['.scraft', '.scraftz'], filmcraft: ['.fcproj'], designcraft: ['.designcraft'],
  deckcraft: ['.deckcraft'], figcraft: ['.figcraft'], effectcraft: ['.ecproj'], materialcraft: ['.sbs', '.mcraft'], texturecraft: ['.tcraft'], anicraft: ['.anicraft'],
};
export const craftProjectExtensions = Object.values(projectExtensions).flat();
export const mediaKind = z.enum(['image', 'video', 'audio', 'vector', 'document', 'project']);
export type MediaKind = z.infer<typeof mediaKind>;
export function mediaKindOf(mime: z.output<typeof acceptedMime>): MediaKind {
  if (mime === 'image/svg+xml') return 'vector';
  if (mime === 'image/gif' || rasterMime.safeParse(mime).success) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  return projectMime.has(mime) ? 'project' : 'document';
}

const projectMime = new Set<string>(['application/vnd.otio+json', 'application/x-craft-project', psdMime,
  ...Object.keys(figDocuments), ...Object.keys(designDocuments)]);

type Owned = Pick<Asset, 'mime' | 'name' | 'importReceipt'> & { provenance?: Asset['provenance'] };
/**
 * Whether a Library item is this engine's own project. Its history decides; without an engine there, the module whose
 * tool made it or the file's extension does, also when only the imported file had one.
 */
export function isNativeCraftAsset({ mime, name, provenance, importReceipt }: Owned, engine: string): boolean {
  if (mime !== 'application/x-craft-project') return false;
  const writes = (file = '') => projectExtensions[engine]?.some(extension => file.toLowerCase().endsWith(extension)) ?? false;
  const maker = projectMaker(provenance?.params);
  // A job records the program that wrote the file, such as `deckcraft-cli`.
  if (maker !== undefined) return maker === engine || maker === engine + '-cli' || writes('.' + maker);
  return provenance?.operation.startsWith(engine.replace(/craft$/, '') + '.') === true || writes(name) || writes(importReceipt?.name);
}

/** What the provenance of a Craft project says it was made with: an import and an editor name the module, a job its program. */
function projectMaker(params: unknown): string | undefined {
  const { engine, format } = z.object({ engine: z.unknown(), format: z.unknown() }).partial().safeParse(params).data ?? {};
  const named = z.union([z.string(), z.object({ id: z.string() }).transform(({ id }) => id)]);
  return named.safeParse(engine).data ?? z.string().safeParse(format).data;
}

export const maxMediaBytes = studioLimits.mediaBytes;
export function mediaLimitMessage(limit: number) {
  const gib = 1024 ** 3;
  const readable = limit >= gib ? Number((limit / gib).toFixed(2)) + ' GiB' : limit / 1024 ** 2 + ' MiB';
  return 'The file exceeds the ' + readable + ' limit.';
}
export const maxImageBytes = studioLimits.imageBytes;
export const maxDocumentBytes = studioLimits.documentBytes;
/** One chat message's attachments together: a few of the largest videos. */
export const chatBatchBytes = 4 * studioLimits.mediaBytes;
/** A file opened in an editor is held whole in the server's memory and again in the editor page's. */
export const editorFileBytes = 1024 ** 3;
export function mediaByteLimit(kind: MediaKind) {
  if (kind === 'video') return maxMediaBytes;
  return kind === 'image' || kind === 'vector' ? maxImageBytes : maxDocumentBytes;
}
const count = z.number().int().nonnegative();
export const libraryCounts = z.object({ all: count, images: count, audio: count, videos: count, trash: count });
export type LibraryCounts = z.infer<typeof libraryCounts>;
export const probeMetadata = z.strictObject({
  width: z.number().int().positive().optional(), height: z.number().int().positive().optional(),
  durationMs: z.number().int().nonnegative().optional(), videoCodec: z.string().optional(), audioCodec: z.string().optional(),
  frameRate: z.number().positive().optional(), probeError: z.string().optional(),
  sampleRate: z.number().int().positive().optional(), channels: z.number().int().positive().optional(), pages: z.number().int().positive().optional(),
});
export type Probe = z.infer<typeof probeMetadata>;
export const provenance = z.strictObject({ sourceIds: z.array(id), operation: z.string(), params: json });
export const asset = z.strictObject({
  id, name: label, blob: z.string().regex(/^[a-f0-9]{64}$/), mime: acceptedMime, bytes: z.number().int().nonnegative(),
  folderId: id.nullable(), trashedAt: z.number().nullable(), createdAt: z.number(),
  probe: probeMetadata, provenance: provenance.nullable(),
  importReceipt: z.object({ uploadId: id, name: label, folderId: id.nullable() }).optional(),
});
export const folder = z.strictObject({ id, name: label, parentId: id.nullable() });
export type Asset = z.infer<typeof asset>;
export type Folder = z.infer<typeof folder>;

export const transcodePresets = {
  'youtube-1080p': { width: 1920, height: 1080, description: 'YouTube 1080p' },
  'vertical-1080': { width: 1080, height: 1920, description: 'Vertical 1080p for TikTok, Reels and Shorts' },
  'square-1080': { width: 1080, height: 1080, description: 'Square 1080p for Instagram' },
} as const;
export type TranscodePresetId = keyof typeof transcodePresets;
export const transcodePresetId = z.enum(Object.keys(transcodePresets) as TranscodePresetId[]);
export const jobRequest = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('probe'), assetId: id }),
  z.strictObject({ operation: z.literal('poster'), assetId: id, atMs: z.number().int().nonnegative() }),
  z.strictObject({ operation: z.literal('trim'), assetId: id, startMs: z.number().int().nonnegative(), endMs: z.number().int().positive() }),
  z.strictObject({ operation: z.literal('concat'), assetIds: z.array(id).min(2).max(studioLimits.concatClips) }),
  z.strictObject({ operation: z.literal('proxy'), assetId: id, cacheOnly: z.literal(true).optional() }),
  z.strictObject({ operation: z.literal('transcode'), assetId: id, preset: transcodePresetId.optional() }),
  z.strictObject({ operation: z.literal('render'), plan: renderPlan }),
]);
export type JobRequest = z.infer<typeof jobRequest>;
export const captionJobRequest = z.strictObject({
  operation: z.literal('generate_captions'), projectId: id, revision: z.number().int().nonnegative(), replace: z.literal(true).optional(),
});
export type CaptionJobRequest = z.infer<typeof captionJobRequest>;
export const job = z.strictObject({
  id, request: z.discriminatedUnion('operation', [...jobRequest.options, captionJobRequest]), state: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled']),
  progress: z.number().min(0).max(1).nullable(), result: z.object({ assetId: id.optional(), previewId: id.optional(), probe: probeMetadata.optional(), captions: captionGenerationResult.optional() }).nullable(),
  code: refusalCode.optional(), message: z.string().nullable(), errorId: z.string().optional(), updatedAt: z.number(),
});
export type Job = z.infer<typeof job>;
export const ffmpegStatus = z.object({ ready: z.boolean(), missing: z.array(z.enum(['ffmpeg', 'ffprobe'])), installerAvailable: z.boolean(),
  version: z.string().optional(), source: z.enum(['package', 'PATH']).optional(),
  /** Work the found tools cannot do although `ready` is true; absent when there is none. */
  unavailable: z.array(z.enum(['encode', 'proxy', 'silence'])).optional(),
  /** Set when Studio's own FFmpeg is installed but MP4 is made with the one on PATH. */
  mp4: z.literal('computer').optional(),
  /** Available only with the Linux package that can load Cisco's separately installed binary. */
  openh264: z.object({ enabled: z.boolean(), installed: z.boolean(), usable: z.boolean(), message: z.string().optional() }).optional(),
});
export const setOpenH264 = z.strictObject({ enabled: z.boolean() });
export type FFmpegStatus = z.infer<typeof ffmpegStatus>;

export const silenceResult = z.strictObject({
  state: z.enum(['ok', 'no-audio']),
  ranges: z.array(z.strictObject({ startMs: count, endMs: count, durationMs: count })).max(5000),
});
export type SilenceResult = z.infer<typeof silenceResult>;

export const libraryPage = z.object({ items: z.array(asset), next: id.optional() });
export type LibraryPage = z.output<typeof libraryPage>;
export const folderPage = z.object({ items: z.array(folder), next: id.optional() });
export type FolderPage = z.output<typeof folderPage>;
export const videoJobList = z.array(job);
export type VideoJobList = z.output<typeof videoJobList>;
