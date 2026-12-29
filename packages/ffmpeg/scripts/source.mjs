import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env, has, run } from './commands.mjs';

const fingerprint = 'FCF986EA15E6E293A5644F10B4322F04D67658D8';
export async function sha256(path) {
  const hash = createHash('sha256');
  for await (const data of createReadStream(path)) hash.update(data);
  return hash.digest('hex');
}

export function download(url, path) {
  return run('curl', ['--fail', '--silent', '--show-error', '--location', '--proto', '=https', '--proto-redir', '=https', '--output', path, url], { timeout: 120_000 });
}

export function pinForTarget(pin, target) {
  return { ...pin, libraries: (pin.libraries ?? []).filter(library => !library.targets || library.targets.includes(target)) };
}

export const libraryArchive = library => library.name + '-' + library.version + '.tar.gz';

export async function verifiedSource(pin, cache) {
  const { version, sourceUrl, sourceSha256 } = pin;
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(version) || sourceUrl !== 'https://ffmpeg.org/releases/ffmpeg-' + version + '.tar.xz' ||
      !/^[a-f0-9]{64}$/.test(sourceSha256)) throw new Error('Pin an official FFmpeg release and its SHA-256 in package.json.');
  const archive = join(cache, 'ffmpeg-' + version + '.tar.xz');
  const work = await mkdtemp(join(cache, 'verify-'));
  try {
    const cached = await access(archive).then(() => true, () => false);
    const candidate = cached ? archive : join(work, 'release.tar.xz');
    if (!cached) await download(sourceUrl, candidate);
    if (await sha256(candidate) !== sourceSha256) throw new Error('FFmpeg release does not match the pinned SHA-256: ' + candidate);
    await verifySignature({ candidate, sourceUrl, work });
    if (!cached) await rename(candidate, archive);
    return archive;
  } finally { await rm(work, { recursive: true, force: true }); }
}

async function verifySignature({ candidate, sourceUrl, work }) {
  if (!has('gpg')) { console.log('Pinned SHA-256 verified. GPG is not installed.'); return; }
  const key = join(work, 'release.asc'), signature = join(work, 'ffmpeg.tar.xz.asc');
  await Promise.all([download('https://ffmpeg.org/ffmpeg-devel.asc', key), download(sourceUrl + '.asc', signature)]);
  // gpg-agent puts its socket in the home folder, and macOS caps socket paths at 104 bytes; a folder in the checkout is too deep.
  const home = await mkdtemp(join(tmpdir(), 'sanaa-gpg-'));
  let result;
  try {
    const gpg = ['--batch', '--no-tty', '--no-options', '--homedir', home];
    const environment = { ...env, GNUPGHOME: home };
    await run('gpg', [...gpg, '--import', key], { environment });
    result = await run('gpg', [...gpg, '--status-fd=1', '--verify', signature, candidate], { capture: true, environment });
  } finally {
    await run('gpgconf', ['--homedir', home, '--kill', 'gpg-agent'], { environment: { ...env, GNUPGHOME: home } }).catch(() => {});
    await rm(home, { recursive: true, force: true });
  }
  const valid = result.split('\n').find(line => line.startsWith('[GNUPG:] VALIDSIG '))?.split(' ') ?? [];
  if (valid[2] !== fingerprint && valid.at(-1) !== fingerprint) throw new Error('FFmpeg release signature does not match the pinned signing key.');
  console.log('Pinned SHA-256 and FFmpeg release signature verified.');
}
