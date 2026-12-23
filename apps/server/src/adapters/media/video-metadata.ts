import { lstat } from 'node:fs/promises';
import { maxMediaBytes, Refusal, type Asset } from '@sanaa/contracts';
import type { MetadataCleaner } from '../craft/metadata.js';
import type { createInstaller } from './installer.js';
import { runProcess } from './process.js';

const formats = { 'video/mp4': ['mov', 'mp4'], 'video/quicktime': ['mov', 'mov'], 'video/webm': ['matroska', 'webm'] } as const;
const videoMime = (mime: Asset['mime']): mime is keyof typeof formats => Object.hasOwn(formats, mime);

/** Copy the picture, sound and subtitle streams without re-encoding; tags, chapters, cover art and data tracks stay behind. */
export function createVideoCleaner(installer: Pick<ReturnType<typeof createInstaller>, 'discover'>): MetadataCleaner {
  return async ({ source, output, mime }) => {
    if (!videoMime(mime)) throw new Error('Expected a video file.');
    const { ffmpeg } = await installer.discover();
    if (!ffmpeg) throw new Refusal('unavailable', 'FFmpeg is unavailable.');
    const [demuxer, muxer] = formats[mime];
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-n', '-protocol_whitelist', 'file', '-f', demuxer, '-i', source,
      '-map', '0:V', '-map', '0:a?', '-map', '0:s?', '-c', 'copy', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1',
      // Keep the index at the front of MP4 and MOV, so a player can start before reading the whole file.
      ...(muxer === 'webm' ? [] : ['-movflags', '+faststart']), '-fs', String(maxMediaBytes + 1), '-f', muxer, output];
    await runProcess({ command: ffmpeg, args, timeout: 120_000, signal: AbortSignal.timeout(120_000) });
    // `-fs` stops at the limit instead of failing, so a copy that reached it may be cut short.
    if ((await lstat(output)).size >= maxMediaBytes) throw new Refusal('invalid_input', 'The cleaned video exceeds the Library video size limit.');
    return output;
  };
}
