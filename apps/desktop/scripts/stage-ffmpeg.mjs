import { windowsSystemTool } from '@jini-ai/platform';
import { execFileBuffered } from '@jini-ai/platform/shell';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publishedArchives, releaseAsset, releasePage } from '../../../packages/ffmpeg/releases.mjs';
import { libraryArchive, pinForTarget, sha256 } from '../../../packages/ffmpeg/scripts/source.mjs';

/**
 * Puts the published FFmpeg release for this platform, the same file Studio's installer downloads, into the payload,
 * with the source archives its executables were built from.
 */
export async function stageFfmpeg({ destination, platform = process.platform + '-' + process.arch,
  published = publishedArchives[platform], fetcher = fetch }) {
  await rm(destination, { recursive: true, force: true });
  if (!published) throw new Error('No published FFmpeg release for ' + platform + '.');
  await mkdir(join(destination, 'source'), { recursive: true });
  const save = input => saveVerified(fetcher, destination, input);
  await save({ url: published.url, file: 'release.tar.gz', sha: published.sha256 });
  await extract(destination);
  await rm(join(destination, 'release.tar.gz'));
  // The verified archive carries the exact pins used for its build, which may predate the checkout's recipe.
  const { ffmpeg } = JSON.parse(await readFile(join(destination, 'package.json'), 'utf8'));
  for (const source of sourceArchives(pinForTarget(ffmpeg, platform))) {
    await save({ url: releaseAsset(source.file), file: join('source', source.file), sha: source.sha });
  }
  await appendFile(join(destination, 'SOURCE.md'), '\n## Where to find the source of this copy\n\n' +
    'The source archives are in `source/` beside this file, and on the release page ' + releasePage + '\n');
}

// Relative names: a drive letter can read as a host name to tar.
async function extract(destination) {
  const tar = process.platform === 'win32' ? windowsSystemTool({ relativePath: ['tar.exe'] }) : 'tar';
  const { ok, stderr } = await execFileBuffered(tar, ['-xzf', 'release.tar.gz'], { cwd: destination, timeout: 120_000 });
  if (!ok) throw new Error('tar could not extract FFmpeg: ' + stderr);
}

function sourceArchives(pin) {
  return [{ file: 'ffmpeg-' + pin.version + '.tar.xz', sha: pin.sourceSha256 },
    ...(pin.libraries ?? []).map(library => ({ file: libraryArchive(library), sha: library.sourceSha256 }))];
}

async function saveVerified(fetcher, destination, { url, file, sha }) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error('Could not download ' + url + ': ' + response.status);
  const path = join(destination, file);
  await writeFile(path, Buffer.from(await response.arrayBuffer()));
  if (await sha256(path) === sha) return;
  await rm(path, { force: true });
  throw new Error('The downloaded FFmpeg file does not match the pinned checksum: ' + url);
}
