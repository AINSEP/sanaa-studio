import type { RunProcess } from './process.js';

export type FFmpegTool = { run: RunProcess; ffmpeg: string; signal: AbortSignal; openh264Library?: string };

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
  '-frames:v', '1', '-pix_fmt', 'yuv420p'];

/**
 * The Mac package uses VideoToolbox. The Windows and Linux encoders can be listed even when their runtime
 * implementation is missing, so encode a frame to check it.
 */
export async function ownH264({ run, ffmpeg, signal, openh264Library }: FFmpegTool, platform: string) {
  if (platform === 'linux' && !openh264Library) return false;
  if (platform !== 'win32' && platform !== 'linux') return platform === 'darwin';
  const encoder = platform === 'linux' ? ['libopenh264', '-profile:v', 'high'] : ['h264_mf'];
  return run({ command: ffmpeg, signal, openh264Library, timeout: 10_000, args: [...oneFrame, '-c:v', ...encoder, '-f', 'null', '-'] })
    .then(() => true, () => { signal.throwIfAborted(); return false; });
}
