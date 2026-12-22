import { readFile } from 'node:fs/promises';

/** The packaged app's manifest. Version and module type come from the desktop package, so a release changes one file. */
export async function applicationManifest(desktop) {
  const { version, type } = JSON.parse(await readFile(new URL('package.json', desktop), 'utf8'));
  return { name: 'sanaa-studio-desktop', private: true, version, type, main: 'dist/main.mjs' };
}
