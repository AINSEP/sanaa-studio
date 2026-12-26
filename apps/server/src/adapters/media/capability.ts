import { Refusal, type JobRequest } from '@sanaa/contracts';
import { names, offers, ownH264 } from './h264.js';
import type { createInstaller } from './installer.js';
import type { RunProcess } from './process.js';

export function encoderFor({ source, platform }: { source?: 'package' | 'PATH'; platform: NodeJS.Platform }) {
  if (source !== 'package') return 'path' as const;
  if (platform === 'darwin') return 'videotoolbox' as const;
  return platform === 'win32' ? 'mediafoundation' as const : 'path' as const;
}

const h264Encoders = { videotoolbox: 'h264_videotoolbox', mediafoundation: 'h264_mf', path: 'libx264' };
const noProxy = 'Proxies need Studio’s own FFmpeg, on macOS or Windows.';
const noH264 = 'Studio’s own FFmpeg cannot make H.264 MP4 on this computer. Install an FFmpeg with libx264 on your PATH, then try again.';

type Tools = { installer: ReturnType<typeof createInstaller>; run: RunProcess; platform?: NodeJS.Platform };
export async function selectTools({ installer, run, platform = process.platform }: Tools, request: JobRequest, signal: AbortSignal) {
  const encode = request.operation !== 'probe' && request.operation !== 'poster';
  const found = await installer.discover(signal);
  const chosen = encode ? await encodingPair({ installer, run, platform }, { request, found, signal }) : found;
  const { ffmpeg, ffprobe, source } = chosen;
  if (!ffmpeg || !ffprobe) throw new Refusal('unavailable', 'Both FFmpeg and ffprobe are required. Check your PATH.');
  const encoder = encoderFor({ source, platform });
  if (request.operation === 'proxy' && encoder === 'path') throw new Refusal('unavailable', noProxy);
  const limiterLatency = encode && await checkCapabilities({ run, ffmpeg, signal }, encoder, request);
  return { ffmpeg, ffprobe, encoder, source, limiterLatency };
}

type Found = Awaited<ReturnType<Tools['installer']['discover']>>;
type Job = { request: JobRequest; found: Found; signal: AbortSignal };

/**
 * Studio's own FFmpeg takes a job whenever it can do it. Otherwise a pair on PATH that can takes it, and is never
 * changed: for H.264 where ours has no encoder, and for burning in captions, because ours has no subtitles filter.
 */
async function encodingPair({ installer, run, platform = process.platform }: Tools, { request, found, signal }: Job) {
  if (!found.ffmpeg || found.source !== 'package') return found;
  const tool = { run, ffmpeg: found.ffmpeg, signal };
  const own = await ownH264(tool, platform);
  // A proxy is only ever made by Studio's own encoder.
  if (request.operation === 'proxy') return ownOnly(found, own);
  if (own && await burnsWhatIsAsked(tool, request)) return found;
  // Where ours has no encoder, the capability check below says whether the PATH build can also burn captions.
  const other = await pathPair({ installer, run }, { filters: own ? ['subtitles'] : [], signal });
  if (other) return other;
  if (own) return found;
  throw new Refusal('unavailable', noH264);
}

function ownOnly(found: Found, own: boolean) {
  if (own) return found;
  throw new Refusal('unavailable', noProxy);
}

/** Whether this FFmpeg can burn the captions a render asks for; true when the job asks for none. */
async function burnsWhatIsAsked(tool: Parameters<typeof offers>[0], request: JobRequest) {
  return request.operation !== 'render' || !request.plan.burnCaptions || offers(tool, '-filters', 'subtitles');
}

async function pathPair({ installer, run }: Pick<Tools, 'installer' | 'run'>, { filters, signal }: { filters: string[]; signal: AbortSignal }) {
  const other = await installer.discover(signal, 'PATH');
  if (!other.ffmpeg || !other.ffprobe) return undefined;
  const tool = { run, ffmpeg: other.ffmpeg, signal };
  // A PATH build that cannot be run leaves the choice, and its refusal, as they were.
  const able = await Promise.all([offers(tool, '-encoders', 'libx264'), ...filters.map(name => offers(tool, '-filters', name))])
    .catch(() => [false]);
  signal.throwIfAborted();
  return able.every(Boolean) ? other : undefined;
}

async function checkCapabilities(input: { run: RunProcess; ffmpeg: string; signal: AbortSignal },
  encoder: ReturnType<typeof encoderFor>, request: JobRequest) {
  const list = (flag: string) => input.run({ command: input.ffmpeg, signal: input.signal, timeout: 10_000, args: ['-hide_banner', flag] });
  const name = h264Encoders[encoder];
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
