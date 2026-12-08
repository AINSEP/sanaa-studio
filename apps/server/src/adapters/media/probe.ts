import { probeMetadata, Refusal, type Probe } from '@sanaa/contracts';
import { z } from 'zod';
import type { RunProcess } from './process.js';

const result = z.object({
  streams: z.array(z.object({ codec_type: z.string(), codec_name: z.string().optional(), width: z.number().optional(), height: z.number().optional() })),
  format: z.object({ duration: z.string().optional() }).optional(),
});
export const safeInput = (path: string) => ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm', '-i', path];

export async function probeVideo(input: { run: RunProcess; command: string; path: string; signal: AbortSignal }): Promise<Probe> {
  const raw = await input.run({ ...input, args: ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height', '-of', 'json', ...safeInput(input.path)], timeout: 15_000 });
  const data = result.parse(JSON.parse(raw));
  const video = data.streams.find(stream => stream.codec_type === 'video');
  const audio = data.streams.find(stream => stream.codec_type === 'audio');
  if (!video) throw new Refusal('invalid_input', 'This asset does not contain a video track.');
  const duration = Number(data.format?.duration);
  return probeMetadata.parse({
    width: video.width, height: video.height, videoCodec: video.codec_name, audioCodec: audio?.codec_name,
    durationMs: Number.isFinite(duration) && duration >= 0 ? Math.round(duration * 1000) : undefined,
  });
}
