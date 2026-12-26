import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import { verifyDistribution } from './distribution.js';
import type { ReleaseArchivePort } from './release-archive.js';

type InstallRelease = {
  release: { url: string; sha256: string };
  destination: string;
  archivePort: ReleaseArchivePort;
} & Omit<Parameters<typeof verifyDistribution>[0], 'root'>;

export async function installRelease(input: InstallRelease): Promise<Awaited<ReturnType<typeof verifyDistribution>>> {
  const { destination, signal, archivePort, release, ...verification } = input;
  signal.throwIfAborted();
  const staging = await mkdtemp(join(dirname(destination), '.ffmpeg-'));
  try {
    const archive = join(staging, 'release.tar.gz');
    const unpacked = join(staging, 'distribution');
    await archivePort.download({ url: release.url, sha256: release.sha256, archive, signal });
    await verifyArchive({ archive, signal, expected: release.sha256 });
    await mkdir(unpacked);
    signal.throwIfAborted();
    await archivePort.extract({ archive, destination: unpacked, signal });
    const verified = await verifyDistribution({ ...verification, root: unpacked, signal });
    signal.throwIfAborted();
    try { await rename(unpacked, destination); }
    catch (error) {
      if (!directoryCollision(error)) throw error;
      // A concurrent install may have committed the same release while we verified ours.
      const current = await verifyDistribution({ ...verification, root: destination, signal });
      signal.throwIfAborted();
      return current;
    }
    return { ...verified, ffmpeg: join(destination, relative(unpacked, verified.ffmpeg)),
      ffprobe: join(destination, relative(unpacked, verified.ffprobe)) };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function verifyArchive({ archive, expected, signal }: { archive: string; expected: string; signal: AbortSignal }) {
  signal.throwIfAborted();
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(archive, { signal })) hash.update(chunk);
  if (hash.digest('hex') !== expected) {
    throw new Refusal('unavailable', 'The FFmpeg archive did not match its pinned SHA-256.');
  }
}

function directoryCollision(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOTEMPTY' || code === 'EEXIST';
}
