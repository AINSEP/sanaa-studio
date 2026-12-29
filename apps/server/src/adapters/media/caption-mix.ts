import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { captionPcmRate, Refusal, type RenderSegment } from '@sanaa/contracts';
import type { CaptionAudioFile, CaptionAudioPlan, CaptionGeneration, CaptionJobWork } from '@sanaa/project';
import type { VideoSource } from '@sanaa/video';
import { streamProgress, timelineInput } from './arguments.js';
import { audioMime, probeAudio } from './audio.js';
import { graphFileOption } from './distribution.js';
import { checkLimiter } from './capability.js';
import { temporaryWorkspace } from './cache.js';
import { readCaptionWave } from './caption-wave.js';
import type { MediaLibraryPort } from './engine.js';
import type { createInstaller } from './installer.js';
import { probeVideo } from './probe.js';
import { runProcess, type RunProcess } from './process.js';
import { audioGraph, renderDurationMs } from './project-render.js';

type AudioPort = { directory: string; installer: Pick<ReturnType<typeof createInstaller>, 'discover'>; library: Pick<MediaLibraryPort, 'source'> };
type Clip = Extract<RenderSegment, { kind: 'clip' }>;

export function prepareCaptionMix(port: AudioPort, run: RunProcess = runProcess): CaptionGeneration['prepareAudio'] {
  return async (plan, signal) => {
    const durationMs = renderDurationMs(plan);
    // RIFF encodes the byte count as a 32-bit value, including the WAV header.
    if (durationMs * captionPcmRate * 2 / 1000 >= 0xffffffff - 1024) {
      throw new Refusal('invalid_input', 'The project audio is too long to write captions in one pass.');
    }
    const discovery = await port.installer.discover(signal);
    const { ffmpeg, ffprobe } = discovery;
    if (!ffmpeg || !ffprobe) throw new Refusal('unavailable', 'Install FFmpeg and ffprobe before writing captions.');
    const sources = await captionSources({ plan, library: port.library, probe: source => {
      const input = { ...source, run, command: ffprobe, signal };
      return source.mime && audioMime(source.mime) ? probeAudio({ ...input, mime: source.mime }) : probeVideo(input);
    } });
    const latency = plan.audio.length > 1 && await checkLimiter({ run, ffmpeg, signal });
    const graph = audioGraph({ plan, sources, limiterLatency: latency }).join(';\n');
    return {
      mix: (work, use) => temporaryWorkspace(port.directory, temp =>
        mixAudio({ run, ffmpeg, sources, graph, temp, durationMs, work }, use)),
    };
  };
}

async function captionSources({ plan, library, probe }: {
  plan: CaptionAudioPlan; library: AudioPort['library']; probe(source: Omit<VideoSource, 'probe'>): Promise<VideoSource['probe']>;
}) {
  const clips = plan.audio.flat().filter((item): item is Clip => item.kind === 'clip');
  const sources = new Map<string, VideoSource>();
  for (const id of new Set(clips.map(clip => clip.assetId))) {
    const source = await library.source(id, 'audio');
    const info = await probe(source);
    if (!info.audioCodec) throw new Refusal('invalid_input', 'Choose clips with sound for the Audio tracks.');
    sources.set(id, { ...source, probe: info });
  }
  for (const clip of clips) {
    const { sourceStart, duration } = clip;
    const end = 1000 * (sourceStart.value / sourceStart.rate + duration.value / duration.rate);
    const limit = sources.get(clip.assetId)?.probe.durationMs;
    if (limit !== undefined && end > limit + 0.5) throw new Refusal('invalid_input', 'An Audio clip ends after its source file.');
  }
  return [...sources.values()];
}

async function mixAudio<T>({ run, ffmpeg, sources, graph, temp, durationMs, work }: {
  run: RunProcess; ffmpeg: string; sources: VideoSource[]; graph: string; temp: string; durationMs: number; work: CaptionJobWork;
}, use: (audio: CaptionAudioFile) => Promise<T>) {
  const script = join(temp, 'audio.txt');
  const wave = join(temp, 'audio.wav');
  await writeFile(script, graph);
  const scriptOption = await graphFileOption({ run, ffmpeg, signal: work.signal });
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', '-progress', 'pipe:1', '-nostats',
    ...sources.flatMap(timelineInput), '-filter_complex_threads', '2', scriptOption, script,
    '-map', '[aout]', '-ac', '1', '-ar', String(captionPcmRate), '-c:a', 'pcm_s16le', '-f', 'wav', wave];
  await run({ command: ffmpeg, args, signal: work.signal, cwd: temp, timeout: 180_000 },
    { output: streamProgress({ durationMs, progress: ratio => work.progress(ratio * 0.2) }) });
  work.signal.throwIfAborted();
  work.progress(0.2);
  return readCaptionWave(wave, use);
}
