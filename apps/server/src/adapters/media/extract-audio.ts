import { lstat } from 'node:fs/promises';
import { maxDocumentBytes, Refusal, type ModuleAsset } from '@sanaa/contracts';
import type { DocumentSession } from '../craft/document.js';
import { ffmpegRequest } from './process.js';
import { confinedFfmpeg } from './studio-ffmpeg.js';

type Extract = { source: ModuleAsset; session: Pick<DocumentSession, 'stage' | 'output' | 'runExternal' | 'useOutput'>; signal: AbortSignal };

/** Stage only the first audio stream for the next engine; all FFmpeg launches, including discovery, are confined. */
export function extractAudio(options: { root: string; path: string; windows: boolean }): (input: Extract) => Promise<string> {
  const { confinement, installer } = confinedFfmpeg(options);
  return async ({ source, session, signal }) => {
    const format = videoFormat(source.mime);
    const path = await session.stage({ source, name: 'audio-source.' + format.extension });
    const { ffmpeg, ffprobe } = await installer.discover(signal);
    if (!ffmpeg) throw new Refusal('unavailable', 'FFmpeg is required to extract this video’s audio.');
    const output = session.output('extracted.wav');
    const input = ['-protocol_whitelist', 'file', '-f', format.demuxer, '-i', path];
    const trim = format.demuxer === 'mov' && source.probe.audioCodec === 'aac' && ffprobe
      ? await audioTrim({ command: ffprobe, input, session, confinement, signal }) : [];
    const args = ['-nostdin', '-v', 'error', ...input, ...trim,
      '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1', '-c:a', 'pcm_f32le', '-fs', String(maxDocumentBytes), '-n', output];
    await session.runExternal(ffmpegRequest({ command: ffmpeg, args, signal, timeout: 120_000 }), confinement);
    if ((await lstat(output)).size >= maxDocumentBytes) throw new Refusal('invalid_input', 'The extracted audio exceeds the Library audio size limit.');
    return session.useOutput({ path: output, mime: 'audio/wav', name: 'extracted.wav' });
  };
}

// AAC decodes whole packets. Its last packet can run past the track, even if the picture continues.
async function audioTrim({ command, input, session, confinement, signal }: { command: string; input: string[];
  session: Extract['session']; confinement: ReturnType<typeof confinedFfmpeg>['confinement']; signal: AbortSignal }) {
  const args = ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', ...input];
  const text = await session.runExternal(ffmpegRequest({ command, args, signal, timeout: 15_000 }), confinement, 'read');
  const duration = Number(text.trim());
  return Number.isFinite(duration) && duration > 0 ? ['-af', 'atrim=duration=' + duration] : [];
}

function videoFormat(mime: ModuleAsset['mime']): { demuxer: string; extension: string } {
  if (mime === 'video/webm') return { demuxer: 'matroska', extension: 'webm' };
  if (mime === 'video/quicktime') return { demuxer: 'mov', extension: 'mov' };
  if (mime === 'video/mp4') return { demuxer: 'mov', extension: 'mp4' };
  throw new Refusal('invalid_input', 'Choose a Library video to extract audio.');
}
