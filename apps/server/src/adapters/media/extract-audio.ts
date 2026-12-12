import { stat } from 'node:fs/promises';
import { maxDocumentBytes, Refusal, type ModuleAsset } from '@sanaa/contracts';
import { createConfinement, runConfined } from '../craft/confined.js';
import type { DocumentSession } from '../craft/document.js';
import { createInstaller } from './installer.js';
import { ffmpegRequest } from './process.js';

type Extract = { source: ModuleAsset; session: DocumentSession; signal: AbortSignal };

/** Stage only the first audio stream for the next engine; all FFmpeg launches, including discovery, are confined. */
export function extractAudio(options: { root: string; path: string; windows: boolean }): (input: Extract) => Promise<string> {
  const confinement = createConfinement({ root: options.root, label: 'FFmpeg', sandbox: 'staging-only' });
  const installer = createInstaller(options, {
    run: request => runConfined(ffmpegRequest(request), { readable: [], writable: [] }, confinement),
  });
  return async ({ source, session, signal }) => {
    const format = videoFormat(source.mime);
    const path = await session.stage({ source, name: 'audio-source.' + format.extension });
    const { ffmpeg } = await installer.discover(signal);
    if (!ffmpeg) throw new Refusal('unavailable', 'FFmpeg is required to extract this video’s audio.');
    const output = session.output('extracted.wav');
    const args = ['-nostdin', '-v', 'error', '-protocol_whitelist', 'file', '-f', format.demuxer, '-i', path,
      '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1', '-c:a', 'pcm_f32le', '-fs', String(maxDocumentBytes), '-n', output];
    await session.cli(ffmpegRequest({ command: ffmpeg, args, signal, timeout: 120_000 }), confinement);
    await session.validate({ path: output, mime: 'audio/wav' });
    if ((await stat(output)).size >= maxDocumentBytes) throw new Refusal('invalid_input', 'The extracted audio exceeds the Library audio size limit.');
    return session.stage({ source: { path: output, mime: 'audio/wav' }, name: 'extracted.wav' });
  };
}

function videoFormat(mime: ModuleAsset['mime']): { demuxer: string; extension: string } {
  if (mime === 'video/webm') return { demuxer: 'matroska', extension: 'webm' };
  if (mime === 'video/quicktime') return { demuxer: 'mov', extension: 'mov' };
  if (mime === 'video/mp4') return { demuxer: 'mov', extension: 'mp4' };
  throw new Refusal('invalid_input', 'Choose a Library video to extract audio.');
}
