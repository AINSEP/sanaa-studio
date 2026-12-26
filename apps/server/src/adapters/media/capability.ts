import { Refusal, type JobRequest } from '@sanaa/contracts';
import type { createInstaller } from './installer.js';
import type { RunProcess } from './process.js';

export function encoderFor(input: { source?: 'package' | 'PATH'; platform: NodeJS.Platform }) {
  return input.source === 'package' && input.platform === 'darwin' ? 'videotoolbox' as const : 'path' as const;
}

type Tools = { installer: ReturnType<typeof createInstaller>; run: RunProcess; platform?: NodeJS.Platform };
export async function selectTools({ installer, run, platform = process.platform }: Tools, request: JobRequest, signal: AbortSignal) {
  const encode = request.operation !== 'probe' && request.operation !== 'poster';
  const preference = encode && platform !== 'darwin' ? 'PATH' : undefined;
  const chosen = await installer.discover(signal, preference);
  const { ffmpeg, ffprobe, source } = await captionPair({ installer, run, request, chosen, signal });
  if (!ffmpeg || !ffprobe) throw new Refusal('unavailable', 'Both FFmpeg and ffprobe are required. Check your PATH.');
  const encoder = encoderFor({ source, platform });
  if (request.operation === 'proxy' && encoder !== 'videotoolbox') throw new Refusal('unavailable', 'Proxies need the verified macOS FFmpeg package.');
  const limiterLatency = encode && await checkCapabilities({ run, ffmpeg, signal }, encoder, request);
  return { ffmpeg, ffprobe, encoder, source, limiterLatency };
}

type Found = Awaited<ReturnType<Tools['installer']['discover']>>;

/** Studio's own FFmpeg has no subtitles filter, so a PATH pair that can burn captions takes that render instead. */
async function captionPair(input: { installer: Tools['installer']; run: RunProcess; request: JobRequest; chosen: Found; signal: AbortSignal }) {
  const { installer, run, request, chosen, signal } = input;
  const burns = request.operation === 'render' && request.plan.burnCaptions && chosen.source === 'package';
  if (!burns || !chosen.ffmpeg || await offers({ run, ffmpeg: chosen.ffmpeg, signal }, '-filters', 'subtitles')) return chosen;
  const other = await installer.discover(signal, 'PATH');
  if (!other.ffmpeg || !other.ffprobe) return chosen;
  const tool = { run, ffmpeg: other.ffmpeg, signal };
  // A PATH build that cannot be run leaves the choice, and its refusal, as they were.
  const able = await Promise.all([offers(tool, '-filters', 'subtitles'), offers(tool, '-encoders', 'libx264')]).catch(() => [false]);
  signal.throwIfAborted();
  return able.every(Boolean) ? other : chosen;
}

async function offers(input: { run: RunProcess; ffmpeg: string; signal: AbortSignal }, flag: string, name: string) {
  const listing = await input.run({ command: input.ffmpeg, signal: input.signal, timeout: 10_000, args: ['-hide_banner', flag] });
  return names(listing).has(name);
}

async function checkCapabilities(input: { run: RunProcess; ffmpeg: string; signal: AbortSignal },
  encoder: ReturnType<typeof encoderFor>, request: JobRequest) {
  const list = (flag: string) => input.run({ command: input.ffmpeg, signal: input.signal, timeout: 10_000, args: ['-hide_banner', flag] });
  const name = encoder === 'path' ? 'libx264' : 'h264_videotoolbox';
  const encoders = names(await list('-encoders'));
  if (!encoders.has(name)) throw new Refusal('unavailable', 'The selected FFmpeg lacks the ' + name + ' encoder.');
  if (request.operation !== 'render') return false;
  const filters = names(await list('-filters'));
  if (request.plan.burnCaptions && !filters.has('subtitles')) {
    throw new Refusal('invalid_input', 'This FFmpeg lacks the subtitles filter. Disable caption burning to save a separate SRT file.');
  }
  if (request.plan.audio.length < 2) return false;
  return checkLimiter(input, filters);
}

export async function checkLimiter({ run, ffmpeg, signal }: { run: RunProcess; ffmpeg: string; signal: AbortSignal }, filters?: ReadonlySet<string>) {
  const call = (args: string[]) => run({ command: ffmpeg, signal, timeout: 10_000, args: ['-hide_banner', ...args] });
  const available = filters ?? names(await call(['-filters']));
  if (!available.has('alimiter')) throw new Refusal('unavailable', 'Mixing Audio tracks requires the FFmpeg alimiter filter.');
  // Older builds cannot compensate the limiter's lookahead delay.
  return /^\s+latency\s/m.test(await call(['-h', 'filter=alimiter']));
}

// Only the name column reports capability. Descriptions may mention other filters.
function names(listing: string) {
  return new Set(listing.split('\n').flatMap(line => line.trim().split(/\s+/).slice(1, 2)));
}
