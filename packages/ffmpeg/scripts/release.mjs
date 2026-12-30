import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openh264 } from '../openh264.mjs';
import { isLgplBuildconf } from '../lgpl.mjs';
import { run } from './commands.mjs';
import { libraryArchive, pinForTarget, sha256 } from './source.mjs';
import { targetFor } from './targets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = fileURLToPath(new URL('../../../.cache/ffmpeg/release/', import.meta.url));
const target = process.argv[2];
const settings = targetFor(target);
const { ffmpeg } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const pin = pinForTarget(ffmpeg, target);
const tag = 'ffmpeg-9.1-sanaa.3';
if (settings.host !== process.platform + '-' + process.arch || pin.version !== '9.1') {
  throw new Error('The FFmpeg build target or source version does not match this release.');
}
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
const artifact = manifest.artifacts[target];
if (manifest.version !== pin.version || manifest.license !== 'LGPL' || !artifact || !isLgplBuildconf(artifact.configure)) {
  throw new Error('The release manifest must describe the pinned LGPL build.');
}
const linux = target === openh264.target;
if (linux && (artifact.optionalOpenH264 !== true || !matchesSettings(artifact.configure))) {
  throw new Error('The Linux release needs the runtime OpenH264 adapter configuration.');
}
const adapterSource = 'scripts/openh264/forward.c';
const linuxFiles = linux ? [adapterSource, 'OPENH264-BINARY-LICENSE.txt'] : [];
const binaries = ['ffmpeg', 'ffprobe'].map(name => ({ name, file: join('bin', target, name + settings.exe) }));
await Promise.all(binaries.map(checkBinary));
const sources = [
  { file: 'ffmpeg-' + pin.version + '.tar.xz', title: 'FFmpeg ' + pin.version, sha: pin.sourceSha256 },
  ...pin.libraries.map(library => ({ file: libraryArchive(library), sha: library.sourceSha256,
    title: library.name + ' ' + library.version + ' (' + library.license + ')' })),
];

await mkdir(output, { recursive: true });
for (const source of sources) await copySource(source);
await writeFile(join(root, 'NOTICE'), [
  'FFmpeg ' + pin.version + ' is distributed under the GNU Lesser General Public License, version 2.1 or later.',
  'See LICENSE.LGPL and COPYING.LGPLv2.1. The licence texts of the libraries linked into it are in third-party/.',
  '',
  'Configure command: ' + artifact.configure,
  '',
  ...(linux ? [openh264.credit, 'Optional Cisco OpenH264 is downloaded separately on the user device.',
    'Official binary licence: ' + openh264.licenseUrl, 'See OPENH264-BINARY-LICENSE.txt. The ABI adapter source is in ' + adapterSource + '.', ''] : []),
  'Exact corresponding upstream source:',
  ...sources.map(source => source.title + ': ' + releaseUrl(source.file) + ' SHA-256: ' + source.sha),
  '',
].join('\n'));
await run('tar', ['-czf', join(output, tag + '-' + target + '.tar.gz'), ...binaries.map(binary => binary.file),
  'manifest.json', 'package.json', 'SOURCE.md', 'LICENSE.LGPL', 'COPYING.LGPLv2.1', 'NOTICE', 'third-party', ...linuxFiles],
{ cwd: root, environment: { PATH: process.env.PATH, COPYFILE_DISABLE: '1' } });

function matchesSettings(configure) {
  const actual = new Set(configure.split(/\s+/));
  return settings.flags.every(flag => actual.has(flag));
}

function releaseUrl(file) {
  return 'https://github.com/' + process.env.GITHUB_REPOSITORY + '/releases/download/' + tag + '/' + file;
}

async function copySource({ file, sha }) {
  const source = join(root, '.build', 'downloads', file);
  if (await sha256(source) !== sha) throw new Error('The corresponding source does not match the pinned SHA-256: ' + file);
  await copyFile(source, join(output, file));
}

// A cross-compiled binary cannot run here; verify.mjs checks what it reports on its own system.
async function checkBinary({ name, file }) {
  const path = join(root, file);
  const unchanged = await sha256(path) === artifact[name];
  const reported = settings.cross ? artifact.configure : await run(path, ['-buildconf'], { capture: true });
  if (!unchanged || !isLgplBuildconf(reported) || (linux && !matchesSettings(reported))) {
    throw new Error('Refusing to publish an FFmpeg executable outside the pinned LGPL configuration: ' + name);
  }
}
