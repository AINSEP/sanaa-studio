import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Refusal, type Asset, type JobRequest, type Probe } from '@sanaa/contracts';
import type { EngineInput, MediaEngine, VideoSource } from '@sanaa/video';
import { renderArgs, streamProgress } from './arguments.js';
import { maxMediaBytes } from './files.js';
import type { createInstaller } from './installer.js';
import { probeVideo } from './probe.js';
import { runProcess, type RunProcess } from './process.js';

export type MediaLibraryPort = {
  source(id: string): Promise<{ id: string; path: string }>;
  updateProbe(id: string, probe: Probe): Promise<void>;
  publish(input: { id: string; path: string; request: JobRequest; sources: string[]; probe?: Probe }): Promise<Asset>;
};

export function createNativeMedia(required: { directory: string; installer: ReturnType<typeof createInstaller>; library: MediaLibraryPort }, options: { run?: RunProcess } = {}): MediaEngine {
  const run = options.run ?? runProcess;
  const { installer, library, directory } = required;
  return {
    status: installer.status, install: installer.install,
    async run(request, input, options) {
      const { ffmpeg, ffprobe } = await installer.discover();
      if (!ffmpeg || !ffprobe) throw new Refusal('unavailable', 'Both FFmpeg and ffprobe are required.');
      const probe = (path: string) => probeVideo({ run, command: ffprobe, path, signal: input.signal });
      const ids = request.operation === 'concat' ? request.assetIds : [request.assetId];
      const sources = await readSources({ ids, library, probe });
      checkRange(request, sources[0]!.probe);
      if (request.operation === 'probe') {
        input.signal.throwIfAborted();
        options?.committing();
        await library.updateProbe(request.assetId, sources[0]!.probe);
        return { assetId: request.assetId, probe: sources[0]!.probe };
      }
      return render({ directory, request, input, sources, probe, run, ffmpeg, library, commit: options?.committing });
    },
  };
}

async function readSources(input: { ids: string[]; library: MediaLibraryPort; probe(path: string): Promise<Probe> }) {
  const sources: VideoSource[] = [];
  for (const id of input.ids) {
    const source = await input.library.source(id);
    sources.push({ ...source, probe: await input.probe(source.path) });
  }
  return sources;
}

function checkRange(request: JobRequest, probe: Probe) {
  if (!probe.durationMs) return;
  if (request.operation === 'poster' && request.atMs >= probe.durationMs) throw new Refusal('invalid_input', 'Choose a poster time within the clip.');
  if (request.operation === 'trim' && request.endMs > probe.durationMs) throw new Refusal('invalid_input', 'Choose a trim end within the clip.');
}

async function render(required: {
  directory: string; request: Exclude<JobRequest, { operation: 'probe' }>; input: EngineInput; sources: VideoSource[];
  run: RunProcess; ffmpeg: string; probe(path: string): Promise<Probe>; library: MediaLibraryPort; commit?: () => void;
}) {
  const { directory, request, input, sources, run, ffmpeg, probe, library, commit } = required;
  const poster = request.operation === 'poster';
  await mkdir(directory, { mode: 0o700, recursive: true });
  const temp = await mkdtemp(join(directory, 'job-'));
  const output = join(temp, poster ? 'draft.png' : 'draft.mp4');
  const sealed = join(temp, poster ? 'result.png' : 'result.mp4');
  try {
    const args = renderArgs({ request, sources, output });
    const durationMs = request.operation === 'trim' ? request.endMs - request.startMs
      : sources.reduce((sum, value) => sum + (value.probe.durationMs ?? 0), 0);
    await runBounded({ run, ffmpeg, args, output, durationMs, input });
    const info = await stat(output);
    if (!info.size || info.size > maxMediaBytes) throw new Refusal('invalid_input', 'The render is empty or exceeds the 64 MiB limit.');
    const metadata = poster ? undefined : await probe(output);
    input.signal.throwIfAborted();
    commit?.();
    await rename(output, sealed);
    const asset = await library.publish({ id: input.jobId, path: sealed, request, sources: sources.map(source => source.id), probe: metadata });
    return { assetId: asset.id, probe: asset.probe };
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
}

async function runBounded(required: { run: RunProcess; ffmpeg: string; args: string[]; output: string; durationMs: number; input: EngineInput }) {
  const { run, ffmpeg, args, output, durationMs, input } = required;
  const cap = new AbortController();
  const timer = setInterval(() => {
    void stat(output).then(info => {
      if (info.size > maxMediaBytes) cap.abort(new Refusal('invalid_input', 'The render exceeds the 64 MiB limit.'));
    }, () => { /* FFmpeg may not have opened the output yet. */ });
  }, 250);
  try {
    await run({ command: ffmpeg, args: ['-progress', 'pipe:1', '-nostats', ...args],
      signal: AbortSignal.any([cap.signal, input.signal]), timeout: 180_000 },
    { output: streamProgress({ durationMs, progress: input.progress }) });
  } finally {
    clearInterval(timer);
  }
}
