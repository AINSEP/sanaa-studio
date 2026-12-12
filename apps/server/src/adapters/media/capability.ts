import { Refusal, type JobRequest } from '@sanaa/contracts';
import type { createInstaller } from './installer.js';
import type { RunProcess } from './process.js';

export function encoderFor(input: { source?: 'package' | 'PATH'; platform: NodeJS.Platform }) {
  return input.source === 'package' && input.platform === 'darwin' ? 'videotoolbox' as const : 'path' as const;
}

type Tools = { installer: ReturnType<typeof createInstaller>; run: RunProcess };
export async function selectTools({ installer, run }: Tools, request: JobRequest, signal: AbortSignal) {
  const encode = request.operation !== 'probe' && request.operation !== 'poster';
  const preference = encode && process.platform !== 'darwin' ? 'PATH' : undefined;
  const { ffmpeg, ffprobe, source } = await installer.discover(signal, preference);
  if (!ffmpeg || !ffprobe) throw new Refusal('unavailable', 'Both FFmpeg and ffprobe are required. Check your PATH.');
  const encoder = encoderFor({ source, platform: process.platform });
  if (request.operation === 'proxy' && encoder !== 'videotoolbox') throw new Refusal('unavailable', 'Proxies need the verified macOS FFmpeg package.');
  if (encode) await checkCapabilities({ run, ffmpeg, signal }, encoder, request);
  return { ffmpeg, ffprobe, encoder, source };
}

async function checkCapabilities(input: { run: RunProcess; ffmpeg: string; signal: AbortSignal },
  encoder: ReturnType<typeof encoderFor>, request: JobRequest) {
  const list = (flag: string) => input.run({ command: input.ffmpeg, signal: input.signal, timeout: 10_000, args: ['-hide_banner', flag] });
  const name = encoder === 'path' ? 'libx264' : 'h264_videotoolbox';
  const encoders = names(await list('-encoders'));
  if (!encoders.has(name)) throw new Refusal('unavailable', 'The selected FFmpeg lacks the ' + name + ' encoder.');
  if (request.operation !== 'render') return;
  const filters = names(await list('-filters'));
  if (request.plan.burnCaptions && !filters.has('subtitles')) {
    throw new Refusal('invalid_input', 'This FFmpeg lacks the subtitles filter. Disable caption burning to save a separate SRT file.');
  }
  if (!filters.has('loudnorm')) throw new Refusal('unavailable', 'Rendering requires the FFmpeg loudnorm filter.');
}

// Only the name column reports capability. Descriptions may mention other filters.
function names(listing: string) {
  return new Set(listing.split('\n').map(line => line.trim().split(/\s+/)[1]));
}
