import { FFmpegFailure, Refusal, type JobRequest } from '@sanaa/contracts';
import { names, offers, ownH264, pathH264 } from './h264.js';
import type { VideoEncoder } from './arguments.js';
import type { createInstaller } from './installer.js';
import type { RunProcess } from './process.js';

export function encoderFor({ source, platform }: { source?: 'package' | 'PATH'; platform: NodeJS.Platform }) {
  if (source !== 'package') return 'path' as const;
  if (platform === 'darwin') return 'videotoolbox' as const;
  return platform === 'win32' ? 'mediafoundation' as const : 'path' as const;
}

const h264Encoders = { videotoolbox: 'h264_videotoolbox', mediafoundation: 'h264_mf', path: 'libx264', openh264: 'libopenh264' };
const noProxy = 'Proxies need Studio’s own FFmpeg with an H.264 encoder.';
const noH264 = 'Studio’s own FFmpeg cannot make H.264 MP4 on this computer. Install an FFmpeg with libopenh264 or libx264 on your PATH, then try again.';

type Tools = { installer: ReturnType<typeof createInstaller>; run: RunProcess; platform?: NodeJS.Platform };
export async function selectTools({ installer, run, platform = process.platform }: Tools, request: JobRequest, signal: AbortSignal) {
  const encode = request.operation !== 'probe' && request.operation !== 'poster';
  const discovery = await installer.discover(signal);
  const { ffmpeg: executable, ffprobe: prober } = discovery;
  if (!executable || !prober) throw new FFmpegFailure('unavailable', 'Both FFmpeg and ffprobe are required. Check your PATH.');
  const found = { ...discovery, ffmpeg: executable, ffprobe: prober };
  const chosen = encode ? await encodingPair({ installer, run, platform }, { request, found, signal })
    : { ...found, encoder: encoderFor({ source: found.source, platform }) };
  const { ffmpeg, ffprobe, source, encoder, openh264Library } = chosen;
  const limiterLatency = encode && await checkCapabilities({ run, ffmpeg, signal }, encoder, request);
  return { ffmpeg, ffprobe, encoder, source, limiterLatency, openh264Library };
}

type Found = Awaited<ReturnType<Tools['installer']['discover']>>;
type Pair = Found & { ffmpeg: string; ffprobe: string };
type Selection = Pair & { encoder: VideoEncoder };
type Job = { request: JobRequest; found: Pair; signal: AbortSignal };

/**
 * Studio's own FFmpeg takes a job whenever it can do it. Otherwise a pair on PATH that can takes it, and is never
 * changed: for H.264 where ours has no encoder, and for burning in captions, because ours has no subtitles filter.
 */
async function encodingPair(tools: Tools, job: Job): Promise<Selection> {
  const { found, request, signal } = job;
  if (found.source === 'package') return packagedPair(tools, job);
  if (request.operation === 'proxy') throw new Refusal('unavailable', noProxy);
  const encoder = await pathH264({ run: tools.run, ffmpeg: found.ffmpeg, signal });
  return { ...found, encoder: encoder ?? 'path' };
}

async function packagedPair({ installer, run, platform = process.platform }: Tools, { request, found, signal }: Job): Promise<Selection> {
  const tool = { run, ffmpeg: found.ffmpeg, signal, openh264Library: found.openh264Library };
  const own = await ownH264(tool, platform);
  const encoder: VideoEncoder = platform === 'linux' ? 'openh264' : encoderFor({ source: found.source, platform });
  const packaged = { ...found, encoder };
  if (request.operation === 'proxy') return ownOnly(packaged, own);
  if (own && await burnsWhatIsAsked(tool, request)) return packaged;
  // Where ours has no encoder, the capability check below says whether the PATH build can also burn captions.
  const other = await pathPair({ installer, run }, { filters: own ? ['subtitles'] : [], signal });
  if (other) return other;
  if (own) return packaged;
  throw new Refusal('unavailable', noH264);
}

/** Proxies always use the verified Studio encoder. */
function ownOnly(packaged: Selection, own: boolean) {
  if (own) return packaged;
  throw new Refusal('unavailable', noProxy);
}

/** Whether this FFmpeg can burn the captions a render asks for; true when the job asks for none. */
async function burnsWhatIsAsked(tool: Parameters<typeof offers>[0], request: JobRequest) {
  return request.operation !== 'render' || !request.plan.burnCaptions || offers(tool, '-filters', 'subtitles');
}

async function pathPair({ installer, run }: Pick<Tools, 'installer' | 'run'>, { filters, signal }: { filters: string[]; signal: AbortSignal }) {
  const other = await installer.discover(signal, 'PATH');
  if (!other.ffmpeg || !other.ffprobe) return undefined;
  const pair = { ...other, ffmpeg: other.ffmpeg, ffprobe: other.ffprobe };
  const tool = { run, ffmpeg: pair.ffmpeg, signal };
  // A PATH build that cannot be run leaves the choice, and its refusal, as they were.
  const candidate = await pathH264(tool).then(async encoder => {
    const available = await Promise.all(filters.map(name => offers(tool, '-filters', name)));
    return encoder && available.every(Boolean) ? { ...pair, encoder } : undefined;
  }).catch(() => undefined);
  signal.throwIfAborted();
  return candidate;
}

async function checkCapabilities(input: { run: RunProcess; ffmpeg: string; signal: AbortSignal },
  encoder: VideoEncoder, request: JobRequest) {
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
