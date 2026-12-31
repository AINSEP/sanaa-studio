import { lstat } from 'node:fs/promises';
import { maxDocumentBytes, probeMetadata, FFmpegFailure, Refusal, type Asset, type Probe } from '@sanaa/contracts';
import { z } from 'zod';
import type { MetadataCleaner } from '../craft/metadata.js';
import type { createInstaller } from './installer.js';
import { runProcess, type RunProcess } from './process.js';

const formats = {
  'audio/wav': ['wav', 'wav'],
  'audio/mpeg': ['mp3', 'mp3'],
  'audio/aac': ['aac', 'adts'],
  'audio/flac': ['flac', 'flac'],
  'audio/ogg': ['ogg', 'ogg'],
  'audio/mp4': ['mov', 'ipod'],
  'audio/aiff': ['aiff', 'aiff'],
} as const;

// ffprobe answers "N/A", 0 or an infinite number for what it cannot read; only that field is unknown.
const count = z.coerce.number().int().positive().optional().catch(undefined);
const ffprobeResult = z.object({ streams: z.array(z.object({
  codec_name: z.string().optional(), sample_rate: count, channels: count,
})), format: z.object({ duration: z.coerce.number().nonnegative().optional().catch(undefined) }).optional() });

export const safeAudio = (mime: keyof typeof formats, path: string) =>
  ['-protocol_whitelist', 'file', '-f', formats[mime][0], '-i', path];

export function audioMime(mime: Asset['mime']): mime is keyof typeof formats { return Object.hasOwn(formats, mime); }

export function createAudioCleaner(installer: Pick<ReturnType<typeof createInstaller>, 'discover'>): MetadataCleaner {
  return async ({ source, output, mime }) => {
    if (!audioMime(mime)) throw new Error('Expected an audio file.');
    const { ffmpeg } = await installer.discover();
    if (!ffmpeg) throw new Refusal('unavailable', 'FFmpeg is unavailable.');
    await runProcess({ command: ffmpeg, args: cleanAudioArgs({ source, output, mime }), timeout: 120_000, signal: AbortSignal.timeout(120_000) });
    if ((await lstat(output)).size >= maxDocumentBytes) throw new Refusal('invalid_input', 'The cleaned audio exceeds the Library audio size limit.');
    return output;
  };
}

export async function probeAudio(input: { run: RunProcess; command: string; path: string; mime: Asset['mime']; signal: AbortSignal }): Promise<Probe> {
  if (!audioMime(input.mime)) throw new Refusal('invalid_input', 'This audio format is unsupported.');
  const raw = await input.run({ command: input.command, timeout: 15_000, signal: input.signal, args: [
    '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'format=duration:stream=codec_name,sample_rate,channels', '-of', 'json',
    ...safeAudio(input.mime, input.path),
  ] });
  const data = ffprobeResult.parse(JSON.parse(raw));
  const stream = data.streams[0];
  if (!stream) throw new FFmpegFailure('invalid_input', 'No readable audio track was found. Check that the file is complete and choose a clip with audio.');
  const duration = data.format?.duration;
  return probeMetadata.parse({
    durationMs: duration === undefined ? undefined : Math.round(duration * 1000),
    audioCodec: stream.codec_name, sampleRate: stream.sample_rate, channels: stream.channels,
  });
}

function cleanAudioArgs({ source, output, mime }: { source: string; output: string; mime: keyof typeof formats }) {
  const mp3 = mime === 'audio/mpeg' ? ['-id3v2_version', '0', '-write_id3v1', '0'] : [];
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', ...safeAudio(mime, source), '-map', '0:a',
    '-c:a', 'copy', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', ...mp3,
    '-fs', String(maxDocumentBytes + 1), '-f', formats[mime][1], output];
}
