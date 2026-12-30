import { cp, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from './source.mjs';
import { openh264 } from '../openh264.mjs';
import { minimumMacos } from './targets.mjs';

/**
 * The licence and source notice go in before the binaries and the manifest last, so a publish that
 * stops part way never leaves new executables without their terms.
 */
export async function publish({ source, config, root, target, pin, exe = '' }) {
  const file = name => join(source, name);
  const manifestFile = join(root, 'manifest.json');
  const artifacts = await priorArtifacts(manifestFile, pin.version);
  artifacts[target] = { ffmpeg: await sha256(file('ffmpeg' + exe)), ffprobe: await sha256(file('ffprobe' + exe)), configure: config,
    ...(target === openh264.target ? { optionalOpenH264: true } : {}) };
  await installFile(file('COPYING.LGPLv2.1'), join(root, 'COPYING.LGPLv2.1'));
  await writeFile(join(root, 'SOURCE.md'), sourceNotice({ config, target, pin }));
  const output = join(root, 'bin', target);
  await mkdir(output, { recursive: true });
  for (const name of ['ffmpeg', 'ffprobe']) await installFile(file(name + exe), join(output, name + exe));
  await writeFile(manifestFile + '.tmp', JSON.stringify({ version: pin.version, license: 'LGPL', artifacts }, null, 2) + '\n');
  await rename(manifestFile + '.tmp', manifestFile);
}

async function priorArtifacts(manifestFile, version) {
  const prior = await readFile(manifestFile, 'utf8').then(JSON.parse, error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  return { ...(prior?.version === version ? prior.artifacts : {}) };
}

async function installFile(source, target) {
  await cp(source, target + '.tmp');
  await rename(target + '.tmp', target);
}

function sourceNotice({ config, target, pin }) {
  return '# FFmpeg ' + pin.version + ' corresponding source\n\n' +
    '- Official, unmodified release archive: [' + pin.sourceUrl + '](' + pin.sourceUrl + ')\n' +
    '- SHA-256: `' + pin.sourceSha256 + '`\n' +
    '- [Release signature](' + pin.sourceUrl + '.asc)\n\n' +
    'The ' + target + ' executables were produced with the following configure line.\n\n```sh\n' + config + '\n```\n\n' +
    (target.startsWith('darwin') ? 'Set `MACOSX_DEPLOYMENT_TARGET=' + minimumMacos + '` for FFmpeg and its libraries. ' : '') +
    (target === openh264.target
      ? 'Build the ABI adapter in `scripts/openh264/forward.c` against the pinned OpenH264 headers. ' +
        'The adapter opens the separately installed Cisco library at runtime.\n\n' : '') +
    'Then run `make ffmpeg ffprobe`. There are no Sanaa patches. See `LICENSE.LGPL` and `COPYING.LGPLv2.1`. ' +
    'The exact tarball is retained in the build cache and included when staging the full desktop distribution.\n' +
    'Each Studio release of these executables also holds the source archives: https://github.com/AINSEP/sanaa-studio/releases\n' +
    libraryNotice(pin.libraries ?? []);
}

function libraryNotice(libraries) {
  if (!libraries.length) return '';
  return '\n## Libraries linked into the executables\n\n' +
    'The archive pins and licence texts are listed below and in `third-party/`. The Linux adapter uses only the OpenH264 headers.\n\n' +
    libraries.map(library => '- ' + library.name + ' ' + library.version + ' (' + library.license + '): ' + library.sourceUrl +
      ', SHA-256 `' + library.sourceSha256 + '`').join('\n') + '\n';
}
