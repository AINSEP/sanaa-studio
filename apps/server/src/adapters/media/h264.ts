import type { RunProcess } from './process.js';

export type FFmpegTool = { run: RunProcess; ffmpeg: string; signal: AbortSignal };

/** Whether an FFmpeg lists an encoder or filter of this name; `flag` is -encoders or -filters. */
export async function offers({ run, ffmpeg, signal }: FFmpegTool, flag: string, name: string) {
  return (await listing({ run, ffmpeg, signal }, flag)).has(name);
}

async function listing({ run, ffmpeg, signal }: FFmpegTool, flag: string) {
  return names(await run({ command: ffmpeg, signal, timeout: 10_000, args: ['-hide_banner', flag] }));
}

export async function pathH264(tool: FFmpegTool) {
  const encoders = await listing(tool, '-encoders');
  if (encoders.has('libx264')) return 'path' as const;
  if (encoders.has('libopenh264')) return 'openh264' as const;
}

// Only the name column reports capability. Descriptions may mention other filters.
export function names(listing: string) {
  return new Set(listing.split('\n').flatMap(line => line.trim().split(/\s+/).slice(1, 2)));
}

const oneFrame = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=size=320x240:rate=30',
  '-frames:v', '1', '-pix_fmt', 'yuv420p', '-c:v', 'h264_mf', '-f', 'null', '-'];

/**
 * The Mac package uses VideoToolbox. On Linux, older packages lack OpenH264. Some Windows editions lack Media
 * Foundation even when the encoder is listed, so encode a frame to check it.
 */
export async function ownH264({ run, ffmpeg, signal }: FFmpegTool, platform: string) {
  if (platform === 'linux') return offers({ run, ffmpeg, signal }, '-encoders', 'libopenh264');
  if (platform !== 'win32') return platform === 'darwin';
  return run({ command: ffmpeg, signal, timeout: 10_000, args: oneFrame })
    .then(() => true, () => { signal.throwIfAborted(); return false; });
}
