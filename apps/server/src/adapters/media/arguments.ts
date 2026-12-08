import { buildVideoTranscodeArgs } from '@jini-ai/agent-plugins/ffmpeg-transcode/adapter';
import { Refusal, type JobRequest } from '@sanaa/contracts';
import type { VideoSource } from '@sanaa/video';
import { maxMediaBytes } from './files.js';
import { safeInput } from './probe.js';

const seconds = (ms: number) => (ms / 1000).toFixed(3);
const base = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n'];
const encoders = ['-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4'];

function concatArgs(sources: VideoSource[], output: string) {
  const graphs = sources.flatMap(({ probe }, index) => {
    if (!probe.durationMs) throw new Refusal('invalid_input', 'Each clip needs a known duration for concat.');
    const duration = seconds(probe.durationMs);
    const video = `[${index}:v:0]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p,setpts=PTS-STARTPTS[v${index}]`;
    const silent = `anullsrc=r=48000:cl=stereo:d=${duration}[a${index}]`;
    const audio = `[${index}:a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${duration},asetpts=PTS-STARTPTS[a${index}]`;
    return [video, probe.audioCodec ? audio : silent];
  });
  const inputs = sources.map((_, index) => `[v${index}][a${index}]`).join('');
  const graph = [...graphs, `${inputs}concat=n=${sources.length}:v=1:a=1[v][a]`].join(';');
  return [...base, ...sources.flatMap(source => safeInput(source.path)), '-filter_complex_threads', '2',
    '-filter_complex', graph, '-map', '[v]', '-map', '[a]', ...encoders, output];
}

export function renderArgs(input: { request: Exclude<JobRequest, { operation: 'probe' }>; sources: VideoSource[]; output: string }) {
  const { request, sources, output } = input;
  const source = sources[0]!;
  if (request.operation === 'concat') return concatArgs(sources, output);
  if (request.operation === 'transcode') {
    const args = buildVideoTranscodeArgs({ input: source.path, output, maxOutputBytes: maxMediaBytes + 1 });
    args.splice(args.indexOf('-fs'), 2); // An early size cutoff can produce a valid but silently truncated file.
    args[args.indexOf('-vf') + 1] = "scale='trunc(min(1920,iw)/2)*2':-2";
    args.splice(args.indexOf('-preset'), 0, '-threads', '2');
    return args;
  }
  const inputArgs = [...base, ...safeInput(source.path)];
  if (request.operation === 'poster') return [...inputArgs, '-ss', seconds(request.atMs), '-map', '0:v:0', '-frames:v', '1', '-threads', '2', '-f', 'image2', output];
  return [...inputArgs, '-ss', seconds(request.startMs), '-t', seconds(request.endMs - request.startMs),
    '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', ...encoders, output];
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
