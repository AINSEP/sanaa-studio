import { dirname, join, relative } from 'node:path';
import { downloadCopyAndClear, ManagedDownloadError, windowsSystemTool } from '@jini-ai/platform';
import { execFileBuffered } from '@jini-ai/platform/shell';
import { Refusal } from '@sanaa/contracts';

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
      // Named relative to the empty destination, so any tar reads it: a drive letter would read as a host name.
      const tar = platform === 'win32' ? windowsSystemTool({ relativePath: ['tar.exe'] }) : '/usr/bin/tar';
      const { ok } = await execFileBuffered(tar,
        ['-xzf', relative(destination, archive), '--no-same-owner', '--no-same-permissions'],
        { cwd: destination, env: { PATH: process.env.PATH ?? '' }, signal, timeout: 30_000, maxBuffer: 1024 });
      signal.throwIfAborted();
      if (!ok) throw new Refusal('unavailable', 'Studio could not extract the verified FFmpeg archive.');
    },
  };
}

export const releaseArchive = createReleaseArchive();

function failure(error: unknown) {
  return error instanceof ManagedDownloadError && error.code === 'checksum-mismatch'
    ? 'The FFmpeg archive did not match its pinned SHA-256.'
    : 'Studio could not download the pinned FFmpeg release.';
}
