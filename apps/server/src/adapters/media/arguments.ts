import { buildVideoTranscodeArgs } from '@jini-ai/agent-plugins/ffmpeg-transcode/adapter';
import { Refusal, transcodePresets, type JobRequest, type TranscodePresetId } from '@sanaa/contracts';
import type { VideoSource } from '@sanaa/video';
import { maxMediaBytes } from './files.js';
import { audioMime, safeAudio } from './audio.js';
import { safeInput } from './probe.js';
import { stereoFilter } from './project-render.js';

const seconds = (ms: number) => (ms / 1000).toFixed(3);
const base = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n'];
export type VideoEncoder = 'videotoolbox' | 'mediafoundation' | 'path' | 'openh264';
const mp4 = ['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4'];
const software = ['-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '23'];
const videoToolbox = ['-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-b:v', '4M', '-maxrate', '8M', '-bufsize', '16M'];
// Media Foundation runs on the processor unless a graphics card is asked for, so this needs none.
const mediaFoundation = ['-c:v', 'h264_mf', '-b:v', '4M'];
const openH264 = ['-c:v', 'libopenh264', '-profile:v', 'high', '-threads', '2'];
const videoFlags = { videotoolbox: videoToolbox, mediafoundation: mediaFoundation, path: software, openh264: [...openH264, '-b:v', '4M'] };
const encoders = (encoder: VideoEncoder) => [...videoFlags[encoder], ...mp4];

/** With many inputs each decoder gets one thread, which halves its memory: 64 at 1080p took 1.9 GB instead of 3.9 GB. */
function sparingInput(count: number, input: string[]) {
  return count > 8 ? ['-threads', '1', ...input] : input;
}

function concatArgs(sources: VideoSource[], output: string, encoder: VideoEncoder) {
  const graphs = sources.flatMap(({ probe }, index) => {
    if (!probe.durationMs) throw new Refusal('invalid_input', 'Each clip needs a known duration for concat.');
    const duration = seconds(probe.durationMs);
    const video = `[${index}:v:0]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS[v${index}]`;
    const silent = `anullsrc=r=48000:cl=stereo:d=${duration}[a${index}]`;
    const audio = `[${index}:a:0]aresample=48000,${stereoFilter(probe)},apad,atrim=duration=${duration},asetpts=PTS-STARTPTS[a${index}]`;
    return [video, probe.audioCodec ? audio : silent];
  });
  const inputs = sources.map((_, index) => `[v${index}][a${index}]`).join('');
  const graph = [...graphs, `${inputs}concat=n=${sources.length}:v=1:a=1[v][a]`].join(';');
  return [...base, ...sources.flatMap(source => sparingInput(sources.length, safeInput(source.path))), '-filter_complex_threads', '2',
    '-filter_complex', graph, '-map', '[v]', '-map', '[a]', ...encoders(encoder), output];
}

export function renderArgs(input: { request: Exclude<JobRequest, { operation: 'probe' }>; sources: VideoSource[]; output: string; encoder: VideoEncoder; filterScript?: string; filterScriptOption?: '-filter_complex_script' | '-/filter_complex'; tiffPoster?: boolean }) {
  const { request, sources, output, encoder } = input;

  if (request.operation === 'concat') return concatArgs(sources, output, encoder);
  if (request.operation === 'render') return renderTimelineArgs(input);
  const source = sources[0];
  if (!source) throw new Refusal('invalid_input', 'This operation needs a source clip.');
  if (request.operation === 'transcode') return transcodeArgs({ source: source.path, output, encoder, preset: request.preset });
  const inputArgs = [...base, ...safeInput(source.path)];
  if (request.operation === 'proxy') return proxyArgs(inputArgs, output, encoder);
  if (request.operation === 'poster') return posterArgs(inputArgs, seconds(request.atMs), { tiffPoster: input.tiffPoster, output });
  return [...inputArgs, '-ss', seconds(request.startMs), '-t', seconds(request.endMs - request.startMs),
    '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', ...encoders(encoder), output];
}

function proxyArgs(input: string[], output: string, encoder: VideoEncoder) {
  const codec = { openh264: openH264, mediafoundation: ['-c:v', 'h264_mf'],
    videotoolbox: ['-c:v', 'h264_videotoolbox', '-allow_sw', '1'], path: [] }[encoder];
  return [...input, '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', "scale=w='min(960,iw)':h='min(540,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps=30",
    ...codec, '-b:v', '1400k', '-g', '30', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', '-f', 'mp4', output];
}

function posterArgs(input: string[], at: string, { tiffPoster, output }: { tiffPoster?: boolean; output: string }) {
  const frame = [...input, '-ss', at, '-map', '0:v:0', '-frames:v', '1', '-threads', '2'];
  // The dependency-free build has a TIFF encoder but no zlib-backed PNG encoder.
  if (tiffPoster) frame.push('-vf', "scale=w='min(iw,4096)':h='min(ih,4096)':force_original_aspect_ratio=decrease",
    '-pix_fmt', 'rgb24', '-c:v', 'tiff', '-compression_algo', 'raw');
  return [...frame, '-f', 'image2', output];
}

function presetFilter(preset: TranscodePresetId) {
  const { width, height } = transcodePresets[preset];
  // Fit the display aspect ratio before resetting SAR. YUV 4:2:0 needs even dimensions.
  const fitWidth = `max(2,2*round(min(${width},${height}*dar)/2))`;
  const fitHeight = `max(2,2*round(min(${height},${width}/dar)/2))`;
  // Accurate rounding avoids corrupt rows in older FFmpeg's scaler when resizing before padding.
  return `scale='${fitWidth}':'${fitHeight}':flags=bicubic+accurate_rnd,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}

function transcodeArgs({ source, output, encoder, preset }: { source: string; output: string; encoder: VideoEncoder; preset?: TranscodePresetId }) {
  const args = buildVideoTranscodeArgs({ input: source, output, maxOutputBytes: maxMediaBytes + 1 });
  const sizeFlag = args.indexOf('-fs');
  if (sizeFlag >= 0) args.splice(sizeFlag, 2); // Avoid producing a valid but silently truncated file.
  const vf = args.indexOf('-vf');
  if (vf >= 0) args[vf + 1] = preset ? presetFilter(preset) : "scale='trunc(min(1920,iw)/2)*2':-2";
  applyEncoder(args, encoder, vf);
  return args;
}

function applyEncoder(args: string[], encoder: VideoEncoder, vf: number) {
  if (encoder !== 'path') {
    const start = args.indexOf('-c:v');
    if (start >= 0 && vf > start) args.splice(start, vf - start, ...videoFlags[encoder]);
  } else {
    const preset = args.indexOf('-preset');
    if (preset >= 0) args.splice(preset, 0, '-threads', '2');
  }
}

export function streamProgress(required: { durationMs: number; progress(value: number): void }) {
  let partial = '';
  return (chunk: string) => {
    const lines = (partial + chunk).split('\n');
    partial = (lines.pop() ?? '').slice(-200);
    for (const line of lines) {
      const match = /^out_time_us=(\d+)\s*$/.exec(line);
      if (match && required.durationMs > 0) required.progress(Math.min(0.99, Number(match[1]) / (1000 * required.durationMs)));
    }
  };
}

const timelineFlags = {
  videotoolbox: ['-c:v', 'h264_videotoolbox', '-allow_sw', '1', '-profile:v', 'high', '-b:v', '8M', '-maxrate', '12M', '-bufsize', '24M'],
  mediafoundation: ['-c:v', 'h264_mf', '-b:v', '8M'],
  openh264: [...openH264, '-b:v', '8M'],
  path: ['-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryfast', '-crf', '23', '-threads', '2'],
};

function renderTimelineArgs({ sources, output, encoder, filterScript, filterScriptOption = '-filter_complex_script' }: Parameters<typeof renderArgs>[0]): string[] {
  if (!filterScript) throw new Refusal('invalid_input', 'The render filter graph is missing.');
  const flags = timelineFlags[encoder];
  return [...base, ...sources.flatMap(source => sparingInput(sources.length, timelineInput(source))), '-filter_complex_threads', '2',
    filterScriptOption, filterScript, '-map', '[vout]', '-map', '[aout]', ...flags, '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-f', 'mp4', output];
}

export function timelineInput({ mime, path }: VideoSource) {
  return mime && audioMime(mime) ? safeAudio(mime, path) : safeInput(path);
}
