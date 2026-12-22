import { access, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

/** A matching stamp only counts while the app it describes is still there. */
export async function bundleIsCurrent({ stamp, wanted, bundle }) {
  if (await readFile(stamp, 'utf8').catch(() => '') !== wanted) return false;
  return access(join(bundle, 'Contents', 'MacOS', 'Electron')).then(() => true, () => false);
}

/** A copy-on-write clone needs APFS and one volume; anywhere else an ordinary copy does the same job. */
export async function copyBundle({ from, to }, run) {
  try { run('cp', ['-cR', from, to]); }
  catch {
    await rm(to, { recursive: true, force: true });
    run('cp', ['-R', from, to]);
  }
}
