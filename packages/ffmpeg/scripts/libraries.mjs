import { access, cp, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, run } from './commands.mjs';
import { download, libraryArchive, sha256 } from './source.mjs';

const recipes = {
  libvpx: target => ({ flags: ['--disable-examples', '--disable-tools', '--disable-docs', '--disable-unit-tests',
    '--enable-pic', ...target.libvpx], environment: target.cross ? { CROSS: target.cross } : {} }),
  opus: target => ({ flags: ['--disable-doc', '--disable-extra-programs', ...target.opus], environment: {} }),
};

/** Builds static dependencies and the Linux forwarding adapter against the pinned headers. */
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
    await buildOpenH264Adapter({ source, prefix, version: library.version });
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

async function buildOpenH264Adapter({ source, prefix, version }) {
  const include = join(prefix, 'include');
  const lib = join(prefix, 'lib');
  await mkdir(include, { recursive: true });
  await mkdir(join(lib, 'pkgconfig'), { recursive: true });
  await cp(join(source, 'codec', 'api', 'wels'), join(include, 'wels'), { recursive: true });
  const adapter = new URL('./openh264/forward.c', import.meta.url);
  const object = join(source, 'forward.o');
  await run('cc', ['-std=gnu11', '-O2', '-I' + include, '-c', fileURLToPath(adapter), '-o', object]);
  await run('ar', ['rcs', join(lib, 'libsanaa_openh264_adapter.a'), object]);
  await writeFile(join(lib, 'pkgconfig', 'openh264.pc'), [
    'prefix=' + prefix, 'Name: OpenH264 ABI adapter', 'Description: Optional external encoder',
    'Version: ' + version, 'Libs: -L${prefix}/lib -lsanaa_openh264_adapter -ldl -pthread', 'Cflags: -I${prefix}/include', '',
  ].join('\n'));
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
