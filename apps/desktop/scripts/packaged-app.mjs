import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const release = fileURLToPath(new URL('../release/', import.meta.url));

/** The app that `electron-builder --dir` made for this system. */
export async function packagedApp() {
  const names = {
    darwin: ['mac-arm64', 'mac'].map(folder => join(folder, 'Sanaa Studio.app', 'Contents', 'MacOS', 'Sanaa Studio')),
    win32: [join('win-unpacked', 'Sanaa Studio.exe')],
    linux: [join('linux-unpacked', 'sanaa-studio-desktop')],
  };
  for (const name of names[process.platform] ?? []) {
    const path = join(release, name);
    if (await access(path).then(() => true, () => false)) return path;
  }
  throw new Error('No packaged app for ' + process.platform + '. Run electron-builder --dir first.');
}
