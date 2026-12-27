import type { RunProcess } from './process.js';

export type FFmpegTool = { run: RunProcess; ffmpeg: string; signal: AbortSignal };

/** Whether an FFmpeg lists an encoder or filter of this name; `flag` is -encoders or -filters. */
export async function offers({ run, ffmpeg, signal }: FFmpegTool, flag: string, name: string) {
  return names(await run({ command: ffmpeg, signal, timeout: 10_000, args: ['-hide_banner', flag] })).has(name);
}

// Only the name column reports capability. Descriptions may mention other filters.
export function names(listing: string) {
  return new Set(listing.split('\n').flatMap(line => line.trim().split(/\s+/).slice(1, 2)));
}

const oneFrame = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=size=320x240:rate=30',
  '-frames:v', '1', '-pix_fmt', 'yuv420p', '-c:v', 'h264_mf', '-f', 'null', '-'];

/**
 * Whether Studio's own FFmpeg can make H.264 on this system. The Mac build has VideoToolbox and the Linux build has no
 * encoder. The Windows build has Media Foundation compiled in, which some Windows editions do not carry, so one frame is
 * encoded to find out.
 */
export async function ownH264({ run, ffmpeg, signal }: FFmpegTool, platform: string) {
  if (platform !== 'win32') return platform === 'darwin';
  return run({ command: ffmpeg, signal, timeout: 10_000, args: oneFrame })
    .then(() => true, () => { signal.throwIfAborted(); return false; });
}
