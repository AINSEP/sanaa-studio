import { probeMetadata, FFmpegFailure, Refusal, type Asset, type Probe } from '@sanaa/contracts';
import { z } from 'zod';
import { probeAudio } from './audio.js';
import type { createInstaller } from './installer.js';
import { runProcess, type RunProcess } from './process.js';

const result = z.object({
  streams: z.array(z.object({
    codec_type: z.string(), codec_name: z.string().optional(),
    width: z.number().int().positive().optional().catch(undefined), height: z.number().int().positive().optional().catch(undefined),
    avg_frame_rate: z.string().optional(), r_frame_rate: z.string().optional(), channels: z.number().int().positive().optional().catch(undefined),
  })),
  format: z.object({ duration: z.string().optional() }).optional(),
});
export const safeInput = (path: string) => ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm', '-i', path];

export function createMediaProbe(installer: Pick<ReturnType<typeof createInstaller>, 'discover'>, run: RunProcess = runProcess) {
  return async (input: { path: string; mime: Asset['mime']; kind: 'audio' | 'video' }): Promise<Probe> => {
    const signal = AbortSignal.timeout(15_000);
    try {
      const { ffprobe } = await installer.discover(signal);
      if (!ffprobe) return { probeError: 'ffprobe is unavailable.' };
      const request = { ...input, run, command: ffprobe, signal };
      const probe = await (input.kind === 'audio' ? probeAudio(request) : probeVideo(request));
      return Object.values(probe).some(value => value !== undefined) ? probe : { probeError: 'No media metadata was found.' };
    } catch (error) {
      if (signal.aborted) return { probeError: 'The media probe timed out.' };
      if (error instanceof Refusal) return { probeError: error.message };
      return { probeError: 'ffprobe did not return readable media metadata.' };
    }
  };
}

export async function probeVideo(input: { run: RunProcess; command: string; path: string; signal: AbortSignal }): Promise<Probe> {
  const raw = await input.run({ ...input, args: ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,channels', '-of', 'json', ...safeInput(input.path)], timeout: 15_000 });
  const data = result.parse(JSON.parse(raw));
  const video = data.streams.find(stream => stream.codec_type === 'video');
  const audio = data.streams.find(stream => stream.codec_type === 'audio');
  if (!video) throw new FFmpegFailure('invalid_input', 'No readable video track was found. Check that the file is complete and choose a clip with video.');
  const duration = Number(data.format?.duration);
  return probeMetadata.parse({
    width: video.width, height: video.height, videoCodec: video.codec_name, audioCodec: audio?.codec_name, channels: audio?.channels,
    durationMs: Number.isFinite(duration) && duration >= 0 ? Math.round(duration * 1000) : undefined,
    frameRate: framesPerSecond(video.avg_frame_rate) ?? framesPerSecond(video.r_frame_rate),
  });
}

function framesPerSecond(ratio?: string) {
  const [frames = NaN, seconds = NaN] = (ratio ?? '').split('/').map(Number);
  const rate = frames / seconds;
  return Number.isFinite(rate) && rate > 0 ? rate : undefined;
}
