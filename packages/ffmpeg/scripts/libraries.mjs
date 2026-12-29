import { access, cp, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { env, run } from './commands.mjs';
import { download, libraryArchive, sha256 } from './source.mjs';

const recipes = {
  libvpx: target => ({ flags: ['--disable-examples', '--disable-tools', '--disable-docs', '--disable-unit-tests',
    '--enable-pic', ...target.libvpx], environment: target.cross ? { CROSS: target.cross } : {} }),
  opus: target => ({ flags: ['--disable-doc', '--disable-extra-programs', ...target.opus], environment: {} }),
};

/** Builds the pinned libraries as static archives, so that the executables carry them and need no extra files. */
export async function buildLibraries({ libraries, target, cache, work, notices, jobs }) {
  const prefix = await mkdtemp(join(work, 'prefix-'));
  await mkdir(notices, { recursive: true });
  for (const library of libraries) {
    const archive = await verifiedLibrary(library, cache);
    const source = await mkdtemp(join(work, library.name + '-'));
    try {
      await run('tar', ['-xzf', archive, '-C', source, '--strip-components', '1']);
      for (const name of library.notices) await cp(join(source, name), join(notices, library.name + '-' + name));
      await compile({ library, source, prefix, target, jobs });
    } finally { await rm(source, { recursive: true, force: true }); }
  }
  return prefix;
}

async function compile({ library, source, prefix, target, jobs }) {
  if (library.name === 'openh264') {
    await run('nice', ['-n', '10', 'make', '-j' + jobs, 'PREFIX=' + prefix, 'install-static'],
      { cwd: source, environment: env, timeout: 45 * 60_000 });
    return;
  }
  const recipe = recipes[library.name](target);
  const build = { cwd: source, environment: { ...env, ...target.environment, ...recipe.environment } };
  console.log('Compiling ' + library.name + ' ' + library.version + '.');
  await run('nice', ['-n', '10', './configure', '--prefix=' + prefix, '--disable-shared', '--enable-static', ...recipe.flags],
    { ...build, timeout: 240_000 });
  await run('nice', ['-n', '10', 'make', '-j' + jobs], { ...build, timeout: 45 * 60_000 });
  await run('make', ['install'], { ...build, timeout: 240_000 });
}

async function verifiedLibrary(library, cache) {
  const archive = join(cache, libraryArchive(library));
  const cached = await access(archive).then(() => true, () => false);
  const candidate = cached ? archive : archive + '.part';
  if (!cached) await download(library.sourceUrl, candidate);
  if (await sha256(candidate) !== library.sourceSha256) {
    throw new Error(library.name + ' does not match the pinned SHA-256: ' + candidate);
  }
  if (!cached) await rename(candidate, archive);
  return archive;
}
