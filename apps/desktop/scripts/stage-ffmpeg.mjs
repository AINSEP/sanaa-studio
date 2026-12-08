import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from '../../../packages/ffmpeg/scripts/source.mjs';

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
  const release = 'ffmpeg-' + pin.version + '.tar.xz';
  await mkdir(join(destination, 'source'), { recursive: true });
  await copyVerified(root, destination, { input: join('.build', 'downloads', release), output: join('source', release), sha: pin.sourceSha256 });
  for (const name of ['package.json', 'manifest.json', 'SOURCE.md', 'LICENSE.LGPL', 'COPYING.LGPLv2.1']) {
    await cp(join(root, name), join(destination, name));
  }
}

async function copyVerified(root, destination, { input, output, sha }) {
  const path = join(destination, output);
  await cp(join(root, input), path);
  if (await sha256(path) === sha) return;
  await rm(path, { force: true });
  throw new Error('Staged FFmpeg artifact does not match the pinned checksum: ' + output);
}
