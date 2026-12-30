import { windowsSystemTool } from '@jini-ai/platform';
import { execFileBuffered } from '@jini-ai/platform/shell';
import { appendFile, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { publishedArchives, releaseAsset, releasePage } from '../../../packages/ffmpeg/releases.mjs';
import { libraryArchive, pinForTarget, sha256 } from '../../../packages/ffmpeg/scripts/source.mjs';

/**
 * Stages the pinned FFmpeg distribution and exact corresponding source. Linux desktop builds can stage the
 * archive from the current build while the published installer pins still point at the previous release.
 */
export async function stageFfmpeg({ destination, platform = process.platform + '-' + process.arch,
  published = publishedArchives[platform], fetcher = fetch, built }) {
  await rm(destination, { recursive: true, force: true });
  if (!built && !published) throw new Error('No published FFmpeg release for ' + platform + '.');
  await mkdir(join(destination, 'source'), { recursive: true });
  const save = input => saveVerified(fetcher, destination, input);
  if (built) await copyFile(built, join(destination, 'release.tar.gz'));
  else await save({ url: published.url, file: 'release.tar.gz', sha: published.sha256 });
  await extract(destination);
  await rm(join(destination, 'release.tar.gz'));
  // The verified archive carries the exact pins used for its build, which may predate the checkout's recipe.
  const { ffmpeg } = JSON.parse(await readFile(join(destination, 'package.json'), 'utf8'));
  for (const source of sourceArchives(pinForTarget(ffmpeg, platform))) {
    if (built) await localSource(dirname(built), destination, source);
    else await save({ url: releaseAsset(source.file), file: join('source', source.file), sha: source.sha });
  }
  await appendFile(join(destination, 'SOURCE.md'), '\n## Where to find the source of this copy\n\n' +
    'The source archives are in `source/` beside this file, and on the release page ' + releasePage + '\n');
}

async function localSource(directory, destination, { file, sha }) {
  const path = join(directory, file);
  if (await sha256(path) !== sha) throw new Error('The corresponding source does not match its pinned checksum: ' + file);
  await copyFile(path, join(destination, 'source', file));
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
