import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const load = async <T>(script: string) => await import(new URL('../scripts/' + script, import.meta.url).href) as T;

test('staging starts from an empty directory', async context => {
  const { freshDirectory } = await load<{ freshDirectory(path: string): Promise<void> }>('fresh-directory.mjs');
  const root = await mkdtemp(join(tmpdir(), 'sanaa-staging-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'stale-chunk.js'), 'old');
  await freshDirectory(root);
  assert.deepEqual(await readdir(root), []);
});

type DevBundle = {
  bundleIsCurrent(input: { stamp: string; wanted: string; bundle: string }): Promise<boolean>;
  copyBundle(input: { from: string; to: string }, run: (command: string, args: string[]) => void): Promise<void>;
};

test('the development app is rebuilt when it was deleted but its stamp remains', async context => {
  const { bundleIsCurrent } = await load<DevBundle>('dev-bundle.mjs');
  const root = await mkdtemp(join(tmpdir(), 'sanaa-dev-bundle-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const stamp = join(root, 'stamp.json');
  const bundle = join(root, 'Sanaa Studio.app');
  await writeFile(stamp, 'wanted');
  assert.equal(await bundleIsCurrent({ stamp, wanted: 'wanted', bundle }), false);
  await mkdir(join(bundle, 'Contents', 'MacOS'), { recursive: true });
  await writeFile(join(bundle, 'Contents', 'MacOS', 'Electron'), '');
  assert.equal(await bundleIsCurrent({ stamp, wanted: 'wanted', bundle }), true);
});

test('the development app is copied normally when cloning is not supported', async context => {
  const { copyBundle } = await load<DevBundle>('dev-bundle.mjs');
  const root = await mkdtemp(join(tmpdir(), 'sanaa-dev-copy-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const flags: string[] = [];
  await copyBundle({ from: join(root, 'stock'), to: join(root, 'copy') }, (_command, args) => {
    flags.push(args[0]!);
    if (args[0] === '-cR') throw new Error('clonefile failed');
  });
  assert.deepEqual(flags, ['-cR', '-R']);
});

test('the packaged app takes its version, module type and Electron from the desktop package', async () => {
  const { applicationManifest } = await load<{ applicationManifest(desktop: URL): Promise<object> }>('application-manifest.mjs');
  const desktop = new URL('../', import.meta.url);
  const { version, type } = JSON.parse(await readFile(new URL('package.json', desktop), 'utf8')) as { version: string; type: string };
  assert.deepEqual(await applicationManifest(desktop),
    { name: 'sanaa-studio-desktop', private: true, version, type, main: 'dist/main.mjs' });
  assert.doesNotMatch(await readFile(new URL('electron-builder.yml', desktop), 'utf8'), /electronVersion/);
});
