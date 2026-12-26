import { runProgram } from '@jini-ai/platform/process';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publishedArchives, releaseAsset, releasePage } from '../../../packages/ffmpeg/releases.mjs';
import { libraryArchive, sha256 } from '../../../packages/ffmpeg/scripts/source.mjs';

/**
 * Puts the published FFmpeg release for this platform, the same file Studio's installer downloads, into the payload,
 * with the source archives its executables were built from.
 */
export async function stageFfmpeg({ root, destination, platform = process.platform + '-' + process.arch,
  published = publishedArchives[platform], fetcher = fetch }) {
  await rm(destination, { recursive: true, force: true });
  if (!published) throw new Error('No published FFmpeg release for ' + platform + '.');
  await mkdir(join(destination, 'source'), { recursive: true });
  const save = input => saveVerified(fetcher, destination, input);
  await save({ url: published.url, file: 'release.tar.gz', sha: published.sha256 });
  await extract(destination);
  await rm(join(destination, 'release.tar.gz'));
  const { ffmpeg: pin } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  for (const source of sourceArchives(pin)) {
    await save({ url: releaseAsset(source.file), file: join('source', source.file), sha: source.sha });
  }
  await appendFile(join(destination, 'SOURCE.md'), '\n## Where to find the source of this copy\n\n' +
    'The source archives are in `source/` beside this file, and on the release page ' + releasePage + '\n');
}

// Relative names: a drive letter would read as a host name to the tar that comes with Git on Windows.
function extract(destination) {
  return runProgram({
    command: 'tar', args: ['-xzf', 'release.tar.gz'], cwd: destination, env: process.env,
    signal: new AbortController().signal, timeout: 120_000, label: 'FFmpeg extraction', maxStdout: 1024, refuses: () => false,
    messages: { timeout: 'Extracting FFmpeg timed out.', overflow: 'tar printed too much.', refused: 'tar could not extract FFmpeg.' },
  });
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
