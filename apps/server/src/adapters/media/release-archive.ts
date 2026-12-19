import { runProgram } from '../process.js';

export type ReleaseArchivePort = {
  download(input: { url: string; archive: string; signal: AbortSignal }): Promise<void>;
  extract(input: { archive: string; destination: string; signal: AbortSignal }): Promise<void>;
};

const maxArchiveBytes = 256 * 1024 * 1024;

export const releaseArchive: ReleaseArchivePort = {
  async download({ url, archive, signal }) {
    await runProgram({
      command: '/usr/bin/curl', signal, timeout: 240_000, label: 'FFmpeg download', maxStdout: 1024,
      args: ['--disable', '--fail', '--silent', '--show-error', '--location', '--max-redirs', '5',
        '--proto', '=https', '--proto-redir', '=https', '--max-filesize', String(maxArchiveBytes), '--output', archive, '--', url],
      messages: {
        timeout: 'The FFmpeg download timed out.',
        overflow: 'The FFmpeg download returned unexpected output.',
        refused: 'Studio could not download the pinned FFmpeg release.',
      },
    });
  },
  async extract({ archive, destination, signal }) {
    await runProgram({
      command: '/usr/bin/tar', signal, timeout: 30_000, label: 'FFmpeg extraction', maxStdout: 1024,
      args: ['-xzf', archive, '-C', destination, '--no-same-owner', '--no-same-permissions'],
      messages: {
        timeout: 'Extracting the FFmpeg release timed out.',
        overflow: 'Extracting the FFmpeg release returned unexpected output.',
        refused: 'Studio could not extract the verified FFmpeg archive.',
      },
    });
  },
};
