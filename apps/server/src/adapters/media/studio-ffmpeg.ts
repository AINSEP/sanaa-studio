import { realpath } from 'node:fs/promises';
import { createConfinement, runConfined } from '../craft/confined.js';
import { createInstaller } from './installer.js';
import { ffmpegRequest } from './process.js';

type Options = { root: string; path: string; windows: boolean };

/** Studio's FFmpeg installer whose every launch, discovery included, is confined. */
export function confinedFfmpeg(options: Options) {
  const confinement = createConfinement({ root: options.root, label: 'FFmpeg', sandbox: 'staging-only' });
  const installer = createInstaller(options, {
    run: request => runConfined(ffmpegRequest(request), { readable: [], writable: [] }, confinement),
  });
  return { confinement, installer };
}

/** The real path of Studio's own installed and hash-checked FFmpeg, for a job that may start it; never one on PATH. */
export function installedFfmpeg(options: Options): (signal: AbortSignal) => Promise<string | undefined> {
  const { installer } = confinedFfmpeg(options);
  return async signal => {
    const { ffmpeg } = await installer.discover(signal, 'package');
    return ffmpeg && realpath(ffmpeg);
  };
}
