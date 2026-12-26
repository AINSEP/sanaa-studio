import { dirname, join } from 'node:path';
import { downloadCopyAndClear, ManagedDownloadError, windowsSystemTool } from '@jini-ai/platform';
import { Refusal } from '@sanaa/contracts';
import { runProgram } from '../process.js';

export type ReleaseArchivePort = {
  download(input: { url: string; sha256: string; archive: string; signal: AbortSignal }): Promise<void>;
  extract(input: { archive: string; destination: string; signal: AbortSignal }): Promise<void>;
};

/** Jini downloads and checks the archive: not every system that can run Studio has curl. */
export function createReleaseArchive({ fetcher = fetch, platform = process.platform } = {}): ReleaseArchivePort {
  return {
    async download({ url, sha256, archive, signal }) {
      const timeout = AbortSignal.timeout(240_000);
      const stop = AbortSignal.any([signal, timeout]);
      try {
        await downloadCopyAndClear({
          basePath: join(dirname(archive), 'download'), bucket: 'ffmpeg', fileName: 'release.tar.gz',
          payload: { url, checksum: { algorithm: 'sha256', value: sha256 } }, outputPath: archive, signal: stop,
          // Jini stops waiting on cancel; binding the signal to the request stops the transfer too.
          fetch: (input, init) => fetcher(input, { ...init, signal: stop }),
        });
      } catch (error) {
        signal.throwIfAborted();
        throw new Refusal('unavailable', timeout.aborted ? 'The FFmpeg download timed out.' : failure(error));
      }
    },
    async extract({ archive, destination, signal }) {
      await runProgram({
        command: tarProgram(platform), signal, timeout: 30_000, label: 'FFmpeg extraction', maxStdout: 1024,
        args: ['-xzf', archive, '-C', destination, '--no-same-owner', '--no-same-permissions'],
        messages: {
          timeout: 'Extracting the FFmpeg release timed out.',
          overflow: 'Extracting the FFmpeg release returned unexpected output.',
          refused: 'Studio could not extract the verified FFmpeg archive.',
        },
      });
    },
  };
}

export const releaseArchive = createReleaseArchive();

function failure(error: unknown) {
  return error instanceof ManagedDownloadError && error.code === 'checksum-mismatch'
    ? 'The FFmpeg archive did not match its pinned SHA-256.'
    : 'Studio could not download the pinned FFmpeg release.';
}

/** Windows carries its own tar, and another one found on PATH may read a drive letter as a host name. */
function tarProgram(platform: NodeJS.Platform) {
  return platform === 'win32' ? windowsSystemTool({ relativePath: ['tar.exe'] }) : '/usr/bin/tar';
}
