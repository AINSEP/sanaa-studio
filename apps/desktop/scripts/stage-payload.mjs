import { cp, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { stageFfmpeg } from './stage-ffmpeg.mjs';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const apps = join(desktop, '..');
const target = join(desktop, 'out', 'payload');
const native = join(target, 'node_modules');
const archive = join(desktop, 'out', 'application');
await mkdir(target, { recursive: true });
await mkdir(archive, { recursive: true });
await cp(join(apps, 'server', 'dist', 'server.mjs'), join(target, 'server.mjs'));
await cp(join(apps, 'server', 'dist', 'voice-speech-helper.swift'), join(target, 'voice-speech-helper.swift'));
await cp(join(apps, 'server', 'dist', 'ffmpeg-guidance.json'), join(target, 'ffmpeg-guidance.json'));
await cp(join(apps, 'agent', 'dist', 'agent.mjs'), join(target, 'agent.mjs'));
await cp(join(apps, 'studio', 'dist'), join(target, 'studio'), { recursive: true });
await cp(join(desktop, 'dist'), join(archive, 'dist'), { recursive: true });
await writeFile(join(archive, 'package.json'), JSON.stringify({ name: 'sanaa-studio-desktop', private: true, version: '0.1.0', main: 'dist/main.mjs' }));
await stageFfmpeg({ root: join(apps, '..', 'packages', 'ffmpeg'), destination: join(target, 'ffmpeg'),
  pathOnly: process.argv.includes('--path-only') });
await stageNative({ name: 'sharp', from: join(apps, 'server'), versions: new Map() });

async function stageNative(input) {
  const root = await resolveModule(input);
  if (!root && input.optional) return;
  if (!root) throw new Error('Missing packaged runtime dependency: ' + input.name);
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const seen = input.versions.get(input.name);
  if (seen === pkg.version) return;
  if (seen) throw new Error('Two packaged versions of ' + input.name);
  input.versions.set(input.name, pkg.version);
  const destination = join(native, input.name);
  await mkdir(dirname(destination), { recursive: true });
  await cp(root, destination, { recursive: true, filter: path => !path.slice(root.length).split(/[\\/]/).includes('node_modules') });
  for (const name of Object.keys(pkg.dependencies ?? {})) await stageNative({ ...input, name, from: root, optional: false });
  for (const name of Object.keys(pkg.optionalDependencies ?? {})) await stageNative({ ...input, name, from: root, optional: true });
}

async function resolveModule({ name, from }) {
  for (let path = from; path !== dirname(path); path = dirname(path)) {
    try { return await realpath(join(path, 'node_modules', name)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
