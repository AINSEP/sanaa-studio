import { cp, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLgplBuildconf } from '../lgpl.mjs';
import { env, run } from './commands.mjs';
import { buildLibraries } from './libraries.mjs';
import { publish } from './publish.mjs';
import { pinForTarget, verifiedSource } from './source.mjs';
import { targetFor } from './targets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const host = process.platform + '-' + process.arch;
const target = process.env.FFMPEG_TARGET || host;
const settings = targetFor(target);
if (settings.host !== host) throw new Error('Build FFmpeg for ' + target + ' on ' + settings.host + '. See README.md.');
const { ffmpeg } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const pin = pinForTarget(ffmpeg, target);
const jobs = Math.max(1, availableParallelism() - 1);
const binaries = ['ffmpeg', 'ffprobe'].map(name => name + settings.exe);
const started = Date.now();
const workRoot = join(root, '.build');
const cache = join(workRoot, 'downloads');
const sources = fileURLToPath(new URL('../../../.cache/ffmpeg/', import.meta.url));
await Promise.all([mkdir(cache, { recursive: true }), mkdir(sources, { recursive: true })]);
const lock = join(workRoot, 'building');
await mkdir(lock);
try {
  const archive = await verifiedSource(pin, cache);
  const notices = join(root, 'third-party');
  await rm(notices, { recursive: true, force: true });
  const prefix = await buildLibraries({ libraries: pin.libraries, target: settings, cache, work: sources, notices, jobs });
  for (const [name, path] of Object.entries(settings.notices ?? {})) await cp(path, join(notices, name));
  const source = await mkdtemp(join(sources, 'source-'));
  try {
    await run('tar', ['-xJf', archive, '-C', source, '--strip-components', '1']);
    await compile(source, prefix);
    const config = await verifyBinaries(source);
    await publish({ source, config, root, target, pin, exe: settings.exe });
  } finally {
    await rm(source, { recursive: true, force: true });
    await rm(prefix, { recursive: true, force: true });
  }
} finally { await rm(lock, { recursive: true, force: true }); }
console.log('FFmpeg ' + pin.version + ' published in ' + ((Date.now() - started) / 1000).toFixed(1) + ' seconds.');

async function compile(source, prefix) {
  // Only the libraries just built are visible to configure; nothing installed on the machine is.
  const build = { cwd: source, environment: { ...env, ...settings.environment, PKG_CONFIG_LIBDIR: join(prefix, 'lib', 'pkgconfig') } };
  console.log('Compiling FFmpeg ' + pin.version + ' for ' + target + ' at reduced priority with ' + jobs + ' jobs.');
  await run('nice', ['-n', '10', './configure', ...settings.flags], { ...build, timeout: 240_000 });
  await run('nice', ['-n', '10', 'make', '-j' + jobs, ...binaries], { ...build, timeout: 90 * 60_000 });
}

// A cross-compiled binary cannot run here, so its configuration is read from the build; verify.mjs runs it on its own system.
async function verifyBinaries(source) {
  const reported = settings.cross
    ? [await readFile(join(source, 'config.h'), 'utf8').then(configuration)]
    : await Promise.all(binaries.map(name => run(join(source, name), ['-buildconf'], { capture: true })));
  for (const value of reported) {
    if (!isLgplBuildconf(value) || !settings.flags.every(flag => value.split(/\s+/).includes(flag))) {
      throw new Error('FFmpeg binaries do not report the intended LGPL configuration.');
    }
  }
  if (settings.cross) await refuseExtraLibraries(source);
  else await checkFilters(source);
  return './configure ' + settings.flags.join(' ');
}

function configuration(header) {
  return /#define FFMPEG_CONFIGURATION "([^"]*)"/.exec(header)?.[1] ?? '';
}

async function refuseExtraLibraries(source) {
  for (const name of binaries) {
    const imports = await run(settings.cross + 'objdump', ['-p', join(source, name)], { capture: true, limit: 4 * 1024 * 1024 });
    const extra = [...imports.matchAll(/DLL Name: (lib\S+)/gi)].map(match => match[1]);
    if (extra.length) throw new Error(name + ' needs libraries that Windows does not include: ' + extra.join(', '));
  }
}

async function checkFilters(source) {
  const listing = await run(join(source, 'ffmpeg'), ['-hide_banner', '-filters'], { capture: true });
  const filters = new Set(listing.split('\n').map(line => line.trim().split(/\s+/)[1]));
  if (!filters.has('alimiter')) throw new Error('Project rendering requires the alimiter filter.');
  if (!filters.has('subtitles')) console.log('No subtitles filter. Project captions will be available as SRT sidecars only.');
}
