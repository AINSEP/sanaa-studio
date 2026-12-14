import { lstat } from 'node:fs/promises';
import { maxDocumentBytes, probeMetadata, Refusal, type Asset, type Probe } from '@sanaa/contracts';
import { z } from 'zod';
import type { MetadataCleaner } from '../craft/metadata.js';
import type { createInstaller } from './installer.js';
import { runProcess } from './process.js';

const formats = {
  'audio/wav': ['wav', 'wav'],
  'audio/mpeg': ['mp3', 'mp3'],
  'audio/aac': ['aac', 'adts'],
  'audio/flac': ['flac', 'flac'],
  'audio/ogg': ['ogg', 'ogg'],
  'audio/mp4': ['mov', 'ipod'],
  'audio/aiff': ['aiff', 'aiff'],
} as const;

const ffprobeResult = z.object({ streams: z.array(z.object({
  codec_name: z.string().optional(), sample_rate: z.coerce.number().int().positive().optional(),
  channels: z.number().int().positive().optional(),
})), format: z.object({ duration: z.coerce.number().nonnegative().optional().catch(undefined) }).optional() });

const safeAudio = (mime: keyof typeof formats, path: string) =>
  ['-protocol_whitelist', 'file', '-f', formats[mime][0], '-i', path];

function audioMime(mime: Asset['mime']): mime is keyof typeof formats { return Object.hasOwn(formats, mime); }

export function createAudioFiles(installer: Pick<ReturnType<typeof createInstaller>, 'discover'>) {
  return {
    probe: (input: { path: string; mime: Asset['mime'] }) => probeAudio({ ...input, installer }).catch(() => undefined),
    clean: (async ({ source, output, mime }) => {
      if (!audioMime(mime)) throw new Error('Expected an audio file.');
      const { ffmpeg } = await installer.discover();
      if (!ffmpeg) throw new Refusal('unavailable', 'FFmpeg is unavailable.');
      await runProcess({ command: ffmpeg, args: cleanAudioArgs({ source, output, mime }), timeout: 120_000, signal: AbortSignal.timeout(120_000) });
      if ((await lstat(output)).size >= maxDocumentBytes) throw new Refusal('invalid_input', 'The cleaned audio exceeds the Library audio size limit.');
      return output;
    }) satisfies MetadataCleaner,
  };
}

async function probeAudio(input: { path: string; mime: Asset['mime']; installer: Pick<ReturnType<typeof createInstaller>, 'discover'> }): Promise<Probe> {
  if (!audioMime(input.mime)) return {};
  const signal = AbortSignal.timeout(15_000);
  const { ffprobe } = await input.installer.discover(signal);
  if (!ffprobe) return {};
  const raw = await runProcess({ command: ffprobe, timeout: 15_000, signal, args: [
    '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'format=duration:stream=codec_name,sample_rate,channels', '-of', 'json',
    ...safeAudio(input.mime, input.path),
  ] });
  const data = ffprobeResult.parse(JSON.parse(raw));
  const stream = data.streams[0];
  const duration = data.format?.duration;
  return probeMetadata.parse({
    durationMs: duration === undefined ? undefined : Math.round(duration * 1000),
    audioCodec: stream?.codec_name, sampleRate: stream?.sample_rate, channels: stream?.channels,
  });
}

function cleanAudioArgs({ source, output, mime }: { source: string; output: string; mime: keyof typeof formats }) {
  const mp3 = mime === 'audio/mpeg' ? ['-id3v2_version', '0', '-write_id3v1', '0'] : [];
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', ...safeAudio(mime, source), '-map', '0:a',
    '-c:a', 'copy', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', ...mp3,
    '-fs', String(maxDocumentBytes + 1), '-f', formats[mime][1], output];
}
