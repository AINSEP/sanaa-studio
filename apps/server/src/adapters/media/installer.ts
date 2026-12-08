import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { Refusal } from '@sanaa/contracts';
import { z } from 'zod';

const names = ['ffmpeg', 'ffprobe'] as const;
type Binary = typeof names[number];
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const manifest = z.strictObject({ version: z.string().regex(/^\d+\.\d+\.\d+$/), license: z.literal('LGPL'), ffmpeg: hash, ffprobe: hash });
type PinnedSource = { manifest: z.input<typeof manifest>; download(name: Binary, options: { signal: AbortSignal }): Promise<Uint8Array> };

export function createInstaller(required: { root: string; path: string; windows: boolean }, options: { source?: PinnedSource } = {}) {
  const installed = join(required.root, 'verified-ffmpeg');
  const path = [installed, ...required.path.split(delimiter).filter(isAbsolute)];
  const filename = (name: Binary) => name + (required.windows ? '.exe' : '');
  const discover = async () => {
    const [ffmpeg, ffprobe] = await Promise.all(names.map(name => executable(path, filename(name))));
    return { ffmpeg, ffprobe };
  };
  const status = async () => {
    const found = await discover();
    const missing = names.filter(name => !found[name]);
    return { ready: missing.length === 0, missing, installerAvailable: Boolean(options.source) };
  };
  return {
    discover, status,
    async install() {
      if ((await status()).ready) return status();
      // TODO: Supply an audited platform build and independently pinned checksums.
      if (!options.source) throw new Refusal('unavailable', 'Automatic installation is not available. Install FFmpeg and ffprobe on your PATH and recheck.');
      await provision({ source: options.source, installed, filename });
      return status();
    },
  };
}

async function executable(dirs: string[], filename: string) {
  for (const directory of dirs) {
    const candidate = join(directory, filename);
    try { await access(candidate, constants.X_OK); return candidate; }
    catch { /* An absent or non-executable candidate does not shadow the next absolute PATH entry. */ }
  }
  return undefined;
}

async function provision(required: { source: PinnedSource; installed: string; filename(name: Binary): string }) {
  const { source, installed, filename } = required;
  const pinned = manifest.parse(source.manifest);
  const staging = installed + '.' + randomUUID();
  await mkdir(staging, { mode: 0o700 });
  try {
    const signal = AbortSignal.timeout(120_000);
    for (const name of names) {
      const bytes = await source.download(name, { signal });
      if (bytes.length > 256 * 1024 * 1024 || createHash('sha256').update(bytes).digest('hex') !== pinned[name]) {
        throw new Refusal('unavailable', 'The downloaded FFmpeg build did not match its pinned checksum.');
      }
      await writeFile(join(staging, filename(name)), bytes, { mode: 0o700, flag: 'wx', signal });
    }
    await rename(staging, installed);
  } finally {
    await rm(staging, { force: true, recursive: true });
  }
}
