import { Refusal, type SilenceResult } from '@sanaa/contracts';
import { probeVideo, safeInput } from './probe.js';
import type { RunProcess } from './process.js';
import type { MediaLibraryPort } from './engine.js';
import type { createInstaller } from './installer.js';

export function createSilenceDetector({ run, installer, library }: {
  run: RunProcess; installer: ReturnType<typeof createInstaller>; library: MediaLibraryPort;
}) {
  /** One decode at a time; the next waits for it. */
  let lane: Promise<unknown> = Promise.resolve();
  const detect = async (assetId: string, cancel?: AbortSignal): Promise<SilenceResult> => {
    cancel?.throwIfAborted();
    const signal = AbortSignal.any([AbortSignal.timeout(10 * 60_000), ...(cancel ? [cancel] : [])]);
    const binary = await installer.discover(signal);
    if (!binary.ffmpeg || !binary.ffprobe || binary.source !== 'package') {
      throw new Refusal('unavailable', 'Silence detection needs the verified FFmpeg package.');
    }
    const { path } = await library.source(assetId);
    const probe = await probeVideo({ run, command: binary.ffprobe, path, signal });
    if (!probe.audioCodec) return { state: 'no-audio', ranges: [] };
    const output = await run({ command: binary.ffmpeg, args: silenceArgs(path), signal, timeout: 9 * 60_000 });
    return { state: 'ok', ranges: silenceRanges(output, probe.durationMs) };
  };
  return (assetId: string, cancel?: AbortSignal) => {
    const next = lane.then(() => detect(assetId, cancel));
    lane = next.catch(() => undefined);
    return next;
  };
}

function silenceArgs(path: string) {
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', ...safeInput(path), '-map', '0:a:0', '-vn', '-sn', '-dn',
    '-af', 'silencedetect=noise=-45dB:d=0.5,ametadata=mode=print:file=-', '-progress', 'pipe:1', '-nostats', '-f', 'null', '-'];
}

export function silenceRanges(output: string, durationMs = Infinity): SilenceResult['ranges'] {
  const ranges: SilenceResult['ranges'] = [];
  let start: number | undefined;
  for (const [, kind, value] of output.matchAll(/^lavfi\.silence_(start|end)=(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*$/gm)) {
    const ms = Math.max(0, Math.round(Number(value) * 1000));
    if (!Number.isSafeInteger(ms)) { start = undefined; continue; }
    if (kind === 'start') { start = ms; continue; }
    addRange(ranges, start, Math.min(ms, durationMs));
    start = undefined;
  }
  // The final decoded audio packet may contain padding beyond the playable clip.
  const end = audioEnd(output);
  if (end !== undefined) addRange(ranges, start, Math.min(end, durationMs));
  if (ranges.length > 5000) throw new Refusal('invalid_input', 'This clip has too many silence ranges to show.');
  return ranges;
}

function addRange(ranges: SilenceResult['ranges'], startMs?: number, endMs?: number) {
  if (startMs !== undefined && endMs !== undefined && endMs > startMs && Number.isSafeInteger(endMs)) {
    ranges.push({ startMs, endMs, durationMs: endMs - startMs });
  }
}

function audioEnd(output: string) {
  if (!/^progress=end\s*$/m.test(output)) return;
  const matches = [...output.matchAll(/^out_time_us=(\d+)\s*$/gm)];
  return Math.round(Number(matches.at(-1)?.[1]) / 1000);
}
