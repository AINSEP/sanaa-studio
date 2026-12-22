import { existsSync } from 'node:fs';
import { copyFile, link, mkdir, mkdtemp, readdir, readlink, rename, rm, symlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repository } from './files.mjs';

// A shared folder of finished engines, laid out like a Studio data folder's `engines/<id>/<version>/`. Studio accepts
// a managed engine when its program file is there and executable, so a linked copy skips the download.
export const engineCache = resolve(process.env.CRAFT_E2E_ENGINES || fileURLToPath(new URL('../.engines', import.meta.url)));

export function requireSandbox() {
  if (process.platform !== 'linux') return;
  if (!existsSync('/usr/bin/bwrap')) throw new Error('Craft engines on Linux need bubblewrap at /usr/bin/bwrap. Install the bubblewrap package.');
  if (!existsSync(join(repository, 'apps/server/dist/sanaa-lockdown'))) {
    throw new Error('The sandbox launcher is not built. Run once from the repository root: node development/scripts/craft-launcher.mjs');
  }
}

async function folders(path) {
  const entries = await readdir(path, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  // Dot folders are staging and trash, never a finished engine.
  return entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => entry.name);
}

async function linkFile(from, to) {
  try { await link(from, to); }
  catch (error) {
    if (error.code !== 'EXDEV' && error.code !== 'EPERM') throw error;
    await copyFile(from, to);
  }
}

async function linkTree(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) await linkTree(source, target);
    else if (entry.isSymbolicLink()) await symlink(await readlink(source), target);
    else await linkFile(source, target);
  }
}

/** An engine and the files downloaded with it, such as `photocraft` and `photocraft-web`. */
export async function seedEngines(data, engines, cache = engineCache) {
  const wanted = (await folders(cache)).filter(id => engines.some(engine => id === engine || id.startsWith(engine + '-')));
  for (const id of wanted) {
    for (const version of await folders(join(cache, id))) await linkTree(join(cache, id, version), join(data, 'engines', id, version));
  }
}

/** Publishes a finished engine by one rename, so a parallel run sees all of it or none of it. */
async function publish(source, target) {
  if (existsSync(target)) return;
  await mkdir(resolve(target, '..'), { recursive: true });
  const stage = await mkdtemp(join(engineCache, '.copy-'));
  try {
    await linkTree(source, join(stage, 'engine'));
    await rename(join(stage, 'engine'), target).catch(error => {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

export async function saveEngines(data) {
  await mkdir(engineCache, { recursive: true });
  const engines = join(data, 'engines');
  for (const id of await folders(engines)) {
    for (const version of await folders(join(engines, id))) await publish(join(engines, id, version), join(engineCache, id, version));
  }
}
