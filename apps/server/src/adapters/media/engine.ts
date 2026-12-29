import { audioMime, probeAudio } from './audio.js';
import { rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { mediaLimitMessage, Refusal, type Asset, type JobRequest, type Probe, type RenderPlan } from '@sanaa/contracts';
import type { EngineInput, MediaEngine, VideoSource } from '@sanaa/video';
import { renderArgs, streamProgress, type VideoEncoder } from './arguments.js';
import { selectTools } from './capability.js';
import { reportedVersion } from './distribution.js';
import { offers } from './h264.js';
import { projectFilterGraph, renderAssetIds, renderDurationMs } from './project-render.js';
import { captions } from '@sanaa/project-formats/captions';
import { maxMediaBytes, maxRenderBytes } from './files.js';
import { ensureSpace } from './disk.js';
import type { createInstaller } from './installer.js';
import { createSilenceDetector } from './silence.js';
import { probeVideo } from './probe.js';
import { temporaryWorkspace, type createMediaCache, type MediaWorkspace } from './cache.js';
import { runProcess, type RunProcess } from './process.js';

export type MediaLibraryPort = {
  source(id: string, kind?: 'video' | 'audio'): Promise<Omit<VideoSource, 'probe'>>;
  updateProbe(id: string, probe: Probe): Promise<void>;
  publish(input: { id: string; path: string; request: JobRequest; sources: string[]; sidecar?: string; probe?: Probe }): Promise<Asset>;
};

export function createNativeMedia(required: { directory: string; installer: ReturnType<typeof createInstaller>; library: MediaLibraryPort; cache?: ReturnType<typeof createMediaCache> }, options: { run?: RunProcess } = {}): MediaEngine & {
  preflight(plan: RenderPlan): Promise<Map<string, number>>;
} {
  const run = options.run ?? runProcess;
  const { installer, library, directory } = required;
  const workspace: MediaWorkspace = required.cache?.workspace ?? ((_kind, work) => temporaryWorkspace(directory, work));
  // Library files never change, so the run that follows a preflight reuses its stream metadata. Binaries are checked again.
  const probed = new WeakMap<RenderPlan, ReadonlyMap<string, Probe>>();
  return {
    status: installer.status, install: installer.install, setOpenH264: installer.setOpenH264,
    silence: createSilenceDetector({ run, installer, library }),
    async preflight(plan) {
      const signal = AbortSignal.timeout(90_000);
      const request = { operation: 'render', plan } as const;
      const { sources } = await prepare({ installer, library, run }, request, signal);
      probed.set(plan, new Map(sources.map(source => [source.id, source.probe])));
      return sourceDurations(plan, sources);
    },
    async run(request, input, options) {
      const { ffmpeg, encoder, sources, probe, tiffPoster, limiterLatency, openh264Library } = await prepare(
        { installer, library, run, known: request.operation === 'render' ? probed.get(request.plan) : undefined }, request, input.signal);
      const first = sources[0];
      if (first) checkRange(request, first.probe);
      if (request.operation === 'probe') {
        if (!first) throw new Refusal('invalid_input', 'Select a source to probe.');
        input.signal.throwIfAborted();
        options?.committing();
        await library.updateProbe(request.assetId, first.probe);
        return { assetId: request.assetId, probe: first.probe };
      }
      return workspace(cacheKind(request.operation), temp =>
        render({ temp, request, input, sources, probe, run, ffmpeg, encoder, tiffPoster, limiterLatency, openh264Library, library, proxies: required.cache?.proxies, commit: options?.committing }));
    },
  };
}

async function prepare(tools: { installer: ReturnType<typeof createInstaller>; library: MediaLibraryPort; run: RunProcess; known?: ReadonlyMap<string, Probe> },
  request: JobRequest, signal: AbortSignal) {
  const { ffmpeg, ffprobe, encoder, source, limiterLatency, openh264Library } = await selectTools(tools, request, signal);
  const probe = (path: string) => probeVideo({ run: tools.run, command: ffprobe, path, signal });
  const ids = request.operation === 'concat' ? request.assetIds :
    request.operation === 'render' ? renderAssetIds(request.plan) : [request.assetId];
  const picture = new Set(request.operation === 'render' ? request.plan.video.flatMap(item => item.kind === 'clip' ? [item.assetId] : []) : ids);
  const audioProbe = (source: Omit<VideoSource, 'probe'>) => source.mime && audioMime(source.mime)
    ? probeAudio({ ...source, mime: source.mime, run: tools.run, command: ffprobe, signal })
    : probe(source.path);
  const sources = await readSources({ ids, library: tools.library, probe: audioProbe, picture, known: tools.known });
  const tiffPoster = request.operation === 'poster' &&
    (source === 'package' || !await offers({ run: tools.run, ffmpeg, signal }, '-encoders', 'png'));
  return { ffmpeg, sources, probe, encoder, tiffPoster, limiterLatency, openh264Library };
}

function sourceDurations(plan: RenderPlan, sources: VideoSource[]) {
  const audio = new Set(plan.audio.flat().flatMap(item => item.kind === 'clip' ? [item.assetId] : []));
  return new Map(sources.map(({ id, probe }) => {
    if (probe.durationMs === undefined) throw new Refusal('invalid_input', 'Each clip needs a known duration.');
    if (audio.has(id) && !probe.audioCodec) throw new Refusal('invalid_input', 'Choose a clip with audio for the Audio track.');
    return [id, probe.durationMs];
  }));
}

async function readSources(input: { ids: string[]; library: MediaLibraryPort; probe(source: Omit<VideoSource, 'probe'>): Promise<Probe>; picture: ReadonlySet<string>; known?: ReadonlyMap<string, Probe> }) {
  const sources: VideoSource[] = [];
  for (const id of input.ids) {
    const source = await input.library.source(id, input.picture.has(id) ? 'video' : 'audio');
    sources.push({ ...source, probe: input.known?.get(id) ?? await input.probe(source) });
  }
  return sources;
}

function checkRange(request: JobRequest, probe: Probe) {
  if (!probe.durationMs) return;
  if (request.operation === 'poster' && request.atMs >= probe.durationMs) throw new Refusal('invalid_input', 'Choose a poster time within the clip.');
  if (request.operation === 'trim' && request.endMs > probe.durationMs) throw new Refusal('invalid_input', 'Choose a trim end within the clip.');
}

async function render(required: {
  temp: string; request: Exclude<JobRequest, { operation: 'probe' }>; input: EngineInput; sources: VideoSource[];
  run: RunProcess; ffmpeg: string; encoder: VideoEncoder; openh264Library?: string; tiffPoster: boolean; limiterLatency: boolean; probe(path: string): Promise<Probe>; library: MediaLibraryPort; proxies?: ReturnType<typeof createMediaCache>['proxies']; commit?: () => void;
}) {
  const { temp, request, input, sources, run, ffmpeg, probe, library, commit, encoder } = required;
  const poster = request.operation === 'poster';
  const output = join(temp, poster ? 'draft.png' : 'draft.mp4');
  const draft = required.tiffPoster ? join(temp, 'frame.tiff') : output;
  const { filterScript, filterScriptOption, sidecar } = await scripts(request, { sources, limiterLatency: required.limiterLatency },
    { temp, run, ffmpeg, signal: input.signal });
  const args = renderArgs({ request, sources, output: draft, encoder, filterScript, filterScriptOption, tiffPoster: required.tiffPoster });
  const limit = request.operation === 'render' ? maxRenderBytes : maxMediaBytes;
  const durationMs = jobDuration(request, sources);
  await runBounded({ run, ffmpeg, args, output: draft, durationMs, input, limit, cwd: temp, openh264Library: required.openh264Library });
  if (draft !== output) await encodePoster(draft, output, input.signal);
  await checkOutputSize(output, limit);
  const metadata = poster ? undefined : await probe(output);
  input.signal.throwIfAborted();
  commit?.();
  if (request.operation === 'proxy' && request.cacheOnly) return storeCachedProxy(required.proxies, { jobId: input.jobId, output, probe: metadata });
  const sealed = join(temp, poster ? 'result.png' : 'result.mp4');
  await rename(output, sealed);
  const asset = await library.publish({ id: input.jobId, path: sealed, sidecar, request, sources: sources.map(source => source.id), probe: metadata });
  return { assetId: asset.id, probe: asset.probe };
}

async function storeCachedProxy(proxies: ReturnType<typeof createMediaCache>['proxies'] | undefined, { jobId, output, probe }: { jobId: string; output: string; probe?: Probe }) {
  if (!proxies) throw new Refusal('unavailable', 'The media cache is unavailable.');
  await proxies.store(jobId, output);
  return { previewId: jobId, probe };
}

function cacheKind(operation: JobRequest['operation']) {
  if (operation === 'proxy') return 'proxies';
  if (operation === 'poster') return 'thumbnails';
  return 'transcodes';
}

function jobDuration(request: JobRequest, sources: VideoSource[]) {
  if (request.operation === 'render') return renderDurationMs(request.plan);
  if (request.operation === 'trim') return request.endMs - request.startMs;
  return sources.reduce((sum, value) => sum + (value.probe.durationMs ?? 0), 0);
}

async function scripts(request: JobRequest, inputs: { sources: VideoSource[]; limiterLatency: boolean },
  { temp, ...tool }: Parameters<typeof graphFileOption>[0] & { temp: string }) {
  if (request.operation !== 'render') return {};
  const { plan } = request;
  const filterScript = join(temp, 'graph.txt');
  await writeFile(filterScript, projectFilterGraph({ plan, ...inputs }));
  const filterScriptOption = await graphFileOption(tool);
  if (plan.captions.length === 0) return { filterScript, filterScriptOption };
  const sidecar = join(temp, 'captions.srt');
  await writeFile(sidecar, captions.write('srt', plan.captions));
  return { filterScript, filterScriptOption, sidecar };
}

async function graphFileOption({ ffmpeg, run, signal }: { ffmpeg: string; run: RunProcess; signal: AbortSignal }) {
  const output = await run({ command: ffmpeg, args: ['-version'], signal, timeout: 5000 });
  const version = Number.parseInt(reportedVersion('ffmpeg', output) ?? '', 10);
  const utility = Number(/^libavutil\s+(\d+)\s*\./m.exec(output)?.[1]);
  // FFmpeg 9 removed the old switch. Keep the graph in a file on both versions to avoid command-line length limits.
  return version >= 9 || utility >= 61 ? '-/filter_complex' as const : '-filter_complex_script' as const;
}

function sizeError(limit: number) {
  return new Refusal('invalid_input', mediaLimitMessage(limit));
}

async function checkOutputSize(output: string, limit = maxMediaBytes) {
  const { size } = await stat(output);
  if (!size) throw new Refusal('invalid_input', 'The render is empty.');
  if (size > limit) throw sizeError(limit);
}

async function encodePoster(source: string, output: string, signal: AbortSignal) {
  await checkOutputSize(source);
  signal.throwIfAborted();
  await sharp(source, { limitInputPixels: 16384 ** 2 }).timeout({ seconds: 15 }).png().toFile(output);
  signal.throwIfAborted();
}

/** A long video takes long to encode: three minutes, or twenty times its length when that is more. */
export const renderTimeout = (durationMs: number) => Math.min(Math.max(180_000, durationMs * 20), 2 ** 31 - 1);

async function runBounded(required: { cwd: string; limit: number; run: RunProcess; ffmpeg: string; args: string[]; output: string; durationMs: number; input: EngineInput; openh264Library?: string }) {
  const { run, ffmpeg, args, output, durationMs, input } = required;
  const cap = new AbortController();
  const timer = setInterval(() => {
    void ensureSpace(required.cwd).catch(error => { cap.abort(error); });
    void stat(output).then(info => {
      if (info.size > required.limit) cap.abort(sizeError(required.limit));
    }, () => { /* FFmpeg may not have opened the output yet. */ });
  }, 250);
  try {
    await run({ command: ffmpeg, cwd: required.cwd, openh264Library: required.openh264Library, args: ['-progress', 'pipe:1', '-nostats', ...args],
      signal: AbortSignal.any([cap.signal, input.signal]), timeout: renderTimeout(durationMs) },
    { output: streamProgress({ durationMs, progress: input.progress }) });
  } finally {
    clearInterval(timer);
  }
}
