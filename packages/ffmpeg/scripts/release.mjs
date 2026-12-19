import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLgplBuildconf } from '../lgpl.mjs';
import { run } from './commands.mjs';
import { sha256 } from './source.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = fileURLToPath(new URL('../../../.cache/ffmpeg/release/', import.meta.url));
const target = process.argv[2];
const { ffmpeg: pin } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const tag = 'ffmpeg-9.1-sanaa.1';
if (process.platform !== 'darwin' || target !== process.platform + '-' + process.arch || pin.version !== '9.1') {
  throw new Error('The FFmpeg build target or source version does not match this release.');
}
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const artifact = manifest.artifacts[target];
if (manifest.version !== pin.version || manifest.license !== 'LGPL' || !artifact || !isLgplBuildconf(artifact.configure)) {
  throw new Error('The release manifest must describe the pinned LGPL build.');
}
const binaries = ['ffmpeg', 'ffprobe'].map(name => join('bin', target, name));
await Promise.all(binaries.map(file => checkBinary(file)));
const sourceName = 'ffmpeg-' + pin.version + '.tar.xz';
const source = join(root, '.build', 'downloads', sourceName);
if (await sha256(source) !== pin.sourceSha256) throw new Error('The corresponding source does not match the pinned SHA-256.');

await mkdir(output, { recursive: true });
const sourceUrl = 'https://github.com/' + process.env.GITHUB_REPOSITORY + '/releases/download/' + tag + '/' + sourceName;
await writeFile(join(root, 'NOTICE'), [
  'FFmpeg ' + pin.version + ' is distributed under the GNU Lesser General Public License, version 2.1 or later.',
  'See LICENSE.LGPL and COPYING.LGPLv2.1.',
  '',
  'Configure command: ' + artifact.configure,
  'Exact corresponding source (unmodified): ' + sourceUrl,
  'SHA-256: ' + pin.sourceSha256,
  '',
].join('\n'));
await run('tar', ['-czf', join(output, tag + '-' + target + '.tar.gz'), ...binaries,
  'manifest.json', 'package.json', 'SOURCE.md', 'LICENSE.LGPL', 'COPYING.LGPLv2.1', 'NOTICE'],
{ cwd: root, environment: { PATH: process.env.PATH, COPYFILE_DISABLE: '1' } });
await copyFile(source, join(output, sourceName));

async function checkBinary(file) {
  const path = join(root, file);
  const name = file.split('/').at(-1);
  if (await sha256(path) !== artifact[name] || !isLgplBuildconf(await run(path, ['-buildconf'], { capture: true }))) {
    throw new Error('Refusing to publish an FFmpeg executable outside the pinned LGPL configuration: ' + name);
  }
}
