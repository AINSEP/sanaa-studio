// Starts the desktop app in development.
// On macOS the stock Electron.app makes the Dock and menu bar say "Electron" with Electron's icon.
// This runs a clone named "Sanaa Studio.app" with the Sanaa icon instead. The clone lives in out/ (gitignored)
// and is a copy-on-write APFS clone, so the shared Electron install is never modified.
import { execFileSync, spawn } from 'node:child_process';
import { copyFile, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleIsCurrent, copyBundle } from './dev-bundle.mjs';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const electron = createRequire(import.meta.url)('electron');
const args = [desktop, ...process.argv.slice(2)];
const executable = process.platform === 'darwin' ? await brandedBundle() : electron;
const child = spawn(executable, args, { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });

async function brandedBundle() {
  const stock = resolve(electron, '../../..');
  const bundle = join(desktop, 'out', 'dev', 'Sanaa Studio.app');
  const icon = join(desktop, 'build', 'icon.icns');
  const stamp = join(desktop, 'out', 'dev', 'stamp.json');
  const wanted = JSON.stringify({ stock, icon: (await stat(icon)).mtimeMs });
  if (!await bundleIsCurrent({ stamp, wanted, bundle })) {
    await rm(bundle, { recursive: true, force: true });
    await mkdir(dirname(bundle), { recursive: true });
    await copyBundle({ from: stock, to: bundle }, execFileSync);
    const plist = join(bundle, 'Contents', 'Info.plist');
    for (const [key, value] of [['CFBundleName', 'Sanaa Studio'], ['CFBundleDisplayName', 'Sanaa Studio'], ['CFBundleIdentifier', 'studio.sanaa.desktop.dev']]) {
      execFileSync('plutil', ['-replace', key, '-string', value, plist]);
    }
    const iconFile = execFileSync('plutil', ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', plist], { encoding: 'utf8' }).trim();
    await copyFile(icon, join(bundle, 'Contents', 'Resources', iconFile.endsWith('.icns') ? iconFile : iconFile + '.icns'));
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'ignore' });
    await writeFile(stamp, wanted);
  }
  return join(bundle, 'Contents', 'MacOS', 'Electron');
}
