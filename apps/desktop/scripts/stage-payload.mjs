import { access, cp, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, sep } from 'node:path';
import { applicationManifest } from './application-manifest.mjs';
import { freshDirectory } from './fresh-directory.mjs';
import { stageFfmpeg } from './stage-ffmpeg.mjs';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const apps = join(desktop, '..');
const target = join(desktop, 'out', 'payload');
const native = join(target, 'node_modules');
const archive = join(desktop, 'out', 'application');
await freshDirectory(target);
await freshDirectory(archive);
if (process.platform === 'linux' && process.arch === 'x64') {
  await cp(join(apps, 'server', 'dist', 'sanaa-lockdown'), join(target, 'sanaa-lockdown'));
}
if (process.platform === 'linux') await stageNode();
await cp(join(apps, 'server', 'dist', 'server.mjs'), join(target, 'server.mjs'));
await cp(join(apps, 'server', 'dist', 'plugin-worker.mjs'), join(target, 'plugin-worker.mjs'));
await cp(join(apps, 'server', 'dist', 'voice-speech-helper.swift'), join(target, 'voice-speech-helper.swift'));
await cp(join(apps, 'server', 'dist', 'ffmpeg-guidance.json'), join(target, 'ffmpeg-guidance.json'));
await cp(join(apps, 'server', 'dist', 'agent-plugins'), join(target, 'agent-plugins'), { recursive: true });
await cp(join(apps, 'server', 'dist', 'fonts'), join(target, 'fonts'), { recursive: true });
await cp(join(apps, 'agent', 'dist', 'agent.mjs'), join(target, 'agent.mjs'));
await cp(join(apps, 'agent', 'dist', 'delete-plugin.js'), join(target, 'delete-plugin.js'));
await cp(join(apps, 'studio', 'dist'), join(target, 'studio'), { recursive: true });
await cp(join(desktop, 'dist'), join(archive, 'dist'), { recursive: true });
await writeFile(join(archive, 'package.json'), JSON.stringify(await applicationManifest(new URL('../', import.meta.url))));
await stageFfmpeg({ destination: join(target, 'ffmpeg'), built: process.env.SANAA_FFMPEG_ARCHIVE });
const versions = new Map();
const from = join(apps, 'server');
await stageNative({ name: 'sharp', from, versions });
await stageNative({ name: '@jini-ai/platform', from, versions });
const providers = '@jini-ai/provider-plugins';
await stageNative({ name: providers, from, versions });
await stageSqlite();
await checkTraceProvider();

/**
 * Linux runs the server on a copy of this Node, not on Electron's (see serverExecutable). An official Node.js build
 * has its LICENSE beside bin/ and needs no libraries of its own; staging fails on one without it.
 */
async function stageNode() {
  await cp(process.execPath, join(target, 'node'));
  await cp(join(dirname(process.execPath), '..', 'LICENSE'), join(target, 'node.LICENSE'));
}

async function checkTraceProvider() {
  const resolve = createRequire(join(target, 'server.mjs')).resolve;
  const manifest = resolve(providers + '/observability-sqlite-trace');
  if (!manifest.startsWith(join(native, providers) + sep)) throw new Error('Missing SQLite trace provider in the desktop payload.');
  await access(join(dirname(manifest), 'server', 'index.mjs'));
}

/** The trace provider loads better-sqlite3 at run time and records nothing without it. Its prebuilt binaries fit any Node or Electron. */
async function stageSqlite() {
  const name = 'better-sqlite3';
  const root = await resolveModule({ name, from });
  if (!root) throw new Error('Missing packaged runtime dependency: ' + name);
  const destination = join(native, name);
  for (const part of ['package.json', 'LICENSE', 'lib']) await cp(join(root, part), join(destination, part), { recursive: true });
  await cp(join(root, 'prebuilds'), join(destination, 'prebuilds'), { recursive: true,
    filter: path => !path.endsWith('.node') || basename(path).startsWith(process.platform + '-') });
  const Database = createRequire(join(native, providers, 'package.json'))(name);
  new Database(':memory:').close();
}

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
