import { studioLimits } from '@sanaa/contracts';
import { z } from 'zod';
import { defineTool, empty, exampleId as sample, id, jobRequest, pagination, Refusal, transcodePresetId } from '@sanaa/contracts';
import type { VideoDeps } from './ports.js';
import type { createRunner } from './runner.js';

const jobId = z.strictObject({ id });
const source = jobId.extend({ assetId: id });
const example = { id: sample, assetId: sample };

function jobTools(runner: ReturnType<typeof createRunner>) {
  return [
    defineTool({ id: 'video.probe', usageNotes: "Use an available Library video assetId and a fresh job ID. Keep the ID on retry of the same job and poll it with video.job.get.", risk: 'write', description: 'Queue a probe of a library video to inspect codecs, size and duration. Poll the returned job ID.', input: source, example, run: ({ id, ...input }) => runner.start({ id, request: { operation: 'probe', ...input } }) }),
    defineTool({ id: 'video.poster', usageNotes: "Use an available Library video assetId and a fresh job ID. Keep the ID on retry of the same job and poll it with video.job.get.", risk: 'write', description: 'Extract a PNG poster frame at the specified millisecond. Returns a cancellable job ID.', input: source.extend({ atMs: z.number().int().nonnegative() }), example: { ...example, atMs: 0 }, run: ({ id, ...input }) => runner.start({ id, request: { operation: 'poster', ...input } }) }),
    defineTool({ id: 'video.trim', usageNotes: "Use an available Library video assetId and a fresh job ID. Keep the ID on retry of the same job and poll it with video.job.get.", risk: 'write', description: 'Trim a video to the interval startMs (inclusive) to endMs (exclusive) and create a new MP4 asset.', input: source.extend({ startMs: z.number().int().nonnegative(), endMs: z.number().int().positive() }), example: { ...example, startMs: 0, endMs: 1000 }, run: ({ id, ...input }) => {
      if (input.endMs <= input.startMs) throw new Refusal('invalid_input', 'The end time must be after the start time.');
      return runner.start({ id, request: { operation: 'trim', ...input } });
    } }),
    defineTool({ id: 'video.concat', usageNotes: "Use available Library video IDs in playback order and a fresh job ID. Poll that ID with video.job.get.", risk: 'write', description: 'Join library clips in input order. Creates a web-safe MP4 asset.', input: jobId.extend({ assetIds: z.array(id).min(2).max(studioLimits.concatClips) }), example: { id: sample, assetIds: [sample, sample] }, run: ({ id, ...input }) => runner.start({ id, request: { operation: 'concat', ...input } }) }),
    defineTool({ id: 'video.proxy.create', usageNotes: "Use an available Library video assetId and a fresh job ID. Keep the ID on retry of the same job and poll it with video.job.get.", risk: 'write', description: 'Queue a silent H.264 MP4 proxy up to 540p. Set cacheOnly for an evictable timeline preview.',
      input: source.extend({ cacheOnly: z.literal(true).optional() }), example,
      run: ({ id, ...input }) => runner.start({ id, request: { operation: 'proxy', ...input } }) }),
    defineTool({ id: 'video.transcode', usageNotes: "Use an available Library video assetId and a fresh job ID. Keep the ID on retry of the same job and poll it with video.job.get.", risk: 'write', description: 'Convert a library video to H.264/AAC MP4 with fast start, optionally fitted to a YouTube, vertical or square export preset.', input: source.extend({ preset: transcodePresetId.optional() }), example, run: ({ id, ...input }) => runner.start({ id, request: jobRequest.parse({ operation: 'transcode', ...input }) }) }),
  ];
}

export function videoTools(deps: VideoDeps, runner: ReturnType<typeof createRunner>) {
  return [
    ...jobTools(runner),
    defineTool({ id: 'video.silence.detect', usageNotes: "Use an available Library video asset ID, not a job ID.", risk: 'read', description: 'Suggest silent regions in one Library clip without making cuts.',
      input: z.strictObject({ assetId: id }), example: { assetId: sample }, run: ({ assetId }) => deps.media.silence(assetId) }),
    defineTool({ id: 'media.ffmpeg.status', risk: 'read', description: 'Check whether the required FFmpeg and ffprobe executables are available.', input: empty, example: {}, run: () => deps.media.status() }),
    defineTool({ id: 'media.ffmpeg.install', risk: 'write', description: 'Install an app-managed build only if a pinned, checksum-verified source is available.', input: empty, example: {}, run: (_, { signal }) => deps.media.install(signal) }),
    defineTool({ id: 'video.jobs.list', usageNotes: "For the next page, use the last returned item’s ID as after.", risk: 'read', description: 'List persisted video jobs and their IDs for inspection or cancellation.', input: z.strictObject(pagination), example: {}, run: async input => Promise.all((await deps.jobs.list(input)).map(job => runner.get(job.id))) }),
    defineTool({ id: 'video.job.get', usageNotes: "Use the ID from queuing the job or video.jobs.list, not the asset ID.", risk: 'read', description: 'Poll a video job by ID for progress, result and status.', input: jobId, example: { id: sample }, run: ({ id }) => runner.get(id) }),
    defineTool({ id: 'video.job.cancel', usageNotes: "Use the ID from queuing the job or video.jobs.list, not the asset ID.", risk: 'write', description: 'Cancel queued or running video work before the output is committed.', input: jobId, example: { id: sample }, run: ({ id }) => runner.cancel(id) }),
  ];
}
