import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLgplBuildconf } from '../lgpl.mjs';
import { run } from './commands.mjs';
import { sha256, verifiedSource } from './source.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = process.platform + '-' + process.arch;
if (process.platform !== 'darwin') throw new Error('This command builds FFmpeg on macOS. See README.md for future Windows and Linux distributions.');
const { ffmpeg: pin } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const jobs = Math.max(1, availableParallelism() - 1);
const configure = ['--disable-gpl', '--disable-nonfree', '--enable-videotoolbox', '--enable-audiotoolbox',
  '--disable-doc', '--disable-debug', '--disable-ffplay', '--enable-pthreads', '--disable-autodetect', '--disable-x86asm'];
const started = Date.now();
const workRoot = join(root, '.build');
const cache = join(workRoot, 'downloads');
const sources = fileURLToPath(new URL('../../../.cache/ffmpeg/', import.meta.url));
await Promise.all([mkdir(cache, { recursive: true }), mkdir(sources, { recursive: true })]);
const lock = join(workRoot, 'building');
await mkdir(lock);
try {
  const archive = await verifiedSource(pin, cache);
  const source = await mkdtemp(join(sources, 'source-'));
  try {
    await run('tar', ['-xJf', archive, '-C', source, '--strip-components', '1']);
    const build = { cwd: source };
    console.log('Compiling FFmpeg ' + pin.version + ' for ' + target + ' at reduced priority with ' + jobs + ' jobs.');
    await run('nice', ['-n', '10', './configure', ...configure], { ...build, timeout: 240_000 });
    await run('nice', ['-n', '10', 'make', '-j' + jobs, 'ffmpeg', 'ffprobe'], { ...build, timeout: 90 * 60_000 });
    const config = await verifyBinaries(source);
    await publish({ source, config });
  } finally { await rm(source, { recursive: true, force: true }); }
} finally { await rm(lock, { recursive: true, force: true }); }
console.log('FFmpeg ' + pin.version + ' published in ' + ((Date.now() - started) / 1000).toFixed(1) + ' seconds.');

async function verifyBinaries(source) {
  const [encoder, probe] = await Promise.all(['ffmpeg', 'ffprobe'].map(name =>
    run(join(source, name), ['-buildconf'], { capture: true })));
  for (const value of [encoder, probe]) {
    if (!isLgplBuildconf(value) || !configure.every(flag => value.split(/\s+/).includes(flag))) {
      throw new Error('FFmpeg binaries do not report the intended LGPL configuration.');
    }
  }
  const listing = await run(join(source, 'ffmpeg'), ['-hide_banner', '-filters'], { capture: true });
  const filters = new Set(listing.split('\n').map(line => line.trim().split(/\s+/)[1]));
  if (!filters.has('alimiter')) throw new Error('Project rendering requires the alimiter filter.');
  if (!filters.has('subtitles')) console.log('No subtitles filter. Project captions will be available as SRT sidecars only.');
  return './configure ' + configure.join(' ');
}

async function publish({ source, config }) {
  const manifestFile = join(root, 'manifest.json');
  const prior = await readFile(manifestFile, 'utf8').then(JSON.parse, error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const artifacts = { ...(prior?.version === pin.version ? prior.artifacts : {}) };
  const file = name => join(source, name);
  artifacts[target] = { ffmpeg: await sha256(file('ffmpeg')), ffprobe: await sha256(file('ffprobe')), configure: config };
  const output = join(root, 'bin', target);
  await mkdir(output, { recursive: true });
  for (const name of ['ffmpeg', 'ffprobe']) await installFile(file(name), join(output, name));
  await cp(file('COPYING.LGPLv2.1'), join(root, 'COPYING.LGPLv2.1'));
  await writeFile(join(root, 'SOURCE.md'), sourceNotice(config));
  await writeFile(manifestFile + '.tmp', JSON.stringify({ version: pin.version, license: 'LGPL', artifacts }, null, 2) + '\n');
  await rename(manifestFile + '.tmp', manifestFile);
}

async function installFile(source, target) {
  await cp(source, target + '.tmp');
  await rename(target + '.tmp', target);
}

function sourceNotice(config) {
  return '# FFmpeg ' + pin.version + ' corresponding source\n\n' +
    '- Official, unmodified release archive: [' + pin.sourceUrl + '](' + pin.sourceUrl + ')\n' +
    '- SHA-256: `' + pin.sourceSha256 + '`\n' +
    '- [Release signature](' + pin.sourceUrl + '.asc)\n\n' +
    'The macOS executables were produced with the following configure line.\n\n```sh\n' + config + '\n```\n\n' +
    'Then run `make ffmpeg ffprobe`. There are no Sanaa patches. See `LICENSE.LGPL` and `COPYING.LGPLv2.1`. ' +
    'The exact tarball is retained in the build cache and included when staging the full desktop distribution.\n';
}
