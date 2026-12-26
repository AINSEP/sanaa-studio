import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { libraryArchive, sha256 } from '../../../packages/ffmpeg/scripts/source.mjs';

export async function stageFfmpeg({ root, destination, pathOnly }) {
  await rm(destination, { recursive: true, force: true });
  if (pathOnly) return;
  const platform = process.platform + '-' + process.arch;
  const read = name => readFile(join(root, name), 'utf8').then(JSON.parse);
  const [{ ffmpeg: pin }, manifest] = await Promise.all([read('package.json'), read('manifest.json')]);
  const artifact = manifest.artifacts[platform];
  if (!artifact || manifest.license !== 'LGPL' || pin.version !== manifest.version) {
    throw new Error('No pinned LGPL FFmpeg build for ' + platform + '. Run pnpm ffmpeg:build first.');
  }
  const binaries = join('bin', platform);
  await mkdir(join(destination, binaries), { recursive: true });
  for (const name of ['ffmpeg', 'ffprobe']) {
    const file = join(binaries, name + (process.platform === 'win32' ? '.exe' : ''));
    await copyVerified(root, destination, { input: file, output: file, sha: artifact[name] });
  }
  await stageSources(root, destination, pin);
  for (const name of ['package.json', 'manifest.json', 'SOURCE.md', 'LICENSE.LGPL', 'COPYING.LGPLv2.1']) {
    await cp(join(root, name), join(destination, name));
  }
}

// Every archive the executables were built from ships with them, with the licence texts of the linked libraries.
async function stageSources(root, destination, pin) {
  const libraries = pin.libraries ?? [];
  const sources = [{ file: 'ffmpeg-' + pin.version + '.tar.xz', sha: pin.sourceSha256 },
    ...libraries.map(library => ({ file: libraryArchive(library), sha: library.sourceSha256 }))];
  await mkdir(join(destination, 'source'), { recursive: true });
  for (const { file, sha } of sources) {
    await copyVerified(root, destination, { input: join('.build', 'downloads', file), output: join('source', file), sha });
  }
  if (libraries.length) await cp(join(root, 'third-party'), join(destination, 'third-party'), { recursive: true });
}

async function copyVerified(root, destination, { input, output, sha }) {
  const path = join(destination, output);
  await cp(join(root, input), path);
  if (await sha256(path) === sha) return;
  await rm(path, { force: true });
  throw new Error('Staged FFmpeg artifact does not match the pinned checksum: ' + output);
}
