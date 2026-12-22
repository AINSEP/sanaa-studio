import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { anicraftModule, anicraftRelease } from '@sanaa/anicraft';
import { asset, craftFinalStates, craftJob, type CraftRelease } from '@sanaa/contracts';
import { filmcraftEditor, filmcraftModule, filmcraftRelease } from '@sanaa/filmcraft';
import { otio } from '@sanaa/project-formats';
import { createAnicraftEngine } from '../src/adapters/anicraft/engine.js';
import { macSandbox, type Sandbox } from '../src/adapters/craft/sandbox.js';
import { createEngineInstaller } from '../src/adapters/engines/installer.js';
import { createFilmcraftEngine } from '../src/adapters/filmcraft/engine.js';
import { compose } from '../src/composition/index.js';
import { animation, cleanGif, video, writeFakeCraft } from './fixtures/craft-media-engine.js';

type Host = Awaited<ReturnType<typeof compose>>;
type Suite = typeof film | typeof anim;
const jobResult = craftJob.loose();
const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
const film = { release: filmcraftRelease, module: filmcraftModule, engine: createFilmcraftEngine, namespace: 'film', command: 'sequence.settings',
  file: video, name: 'Source.mp4', write: 'film.transcode', format: 'h264', expected: 'video/mp4', editor: filmcraftEditor.files } as const;
const anim = { release: anicraftRelease, module: anicraftModule, engine: createAnicraftEngine, namespace: 'anim', command: 'doc.info',
  file: Buffer.from(animation), name: 'Source.anicraft', write: 'anim.export', format: 'gif', expected: 'image/gif', editor: undefined } as const;

async function value(host: Host, id: string, input: unknown) {
  const result = await call(host, id, input);
  assert.ok(result.ok, id + ': ' + JSON.stringify(result));
  return result.value;
}

async function importFile(host: Host, bytes: Buffer, name: string) {
  const { uploadId } = await host.files.stage(bytes, { name });
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null }));
}

function createEngine(suite: Suite, options: Parameters<typeof createAnicraftEngine>[0]) {
  return suite.namespace === 'film' ? film.module({ engine: film.engine(options) }) : anim.module({ engine: anim.engine(options) });
}

type Fixture = { root: string; host: Host; source: string; events(): Promise<Event[]>; profiles: string[][] };
type Event = { id?: string; args?: string[]; params?: { path?: string; paths?: string[]; items?: number[] }; path?: string; project?: string; opened?: string };

async function withFake(suite: Suite, work: (fixture: Fixture) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-craft-media-')));
  const launcher = join(root, 'sandbox-launcher');
  await writeLauncher(launcher);
  const profiles: string[][] = [];
  const sandbox = recordProfile({ sandbox: macSandbox({ hidden: [root], home: root, policy: 'staging-only', work: join(root, 'work'), launcher }), profiles });
  const { release } = suite;
  const filename = release.id + '-cli';
  const log = join(root, 'engine.jsonl');
  await writeFakeCraft({ id: release.id, version: release.version, executable: join(root, 'engines', release.id, release.version, filename), log });
  if (suite.editor) await writeEditorPage(root, suite.editor);
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false,
    modules: [createEngine(suite, { root, platform: 'darwin', release, confinement: { sandbox } })],
    engineInstaller: createEngineInstaller({ root, platform: 'darwin-arm64' }) });
  try {
    const listing = host.modules.catalog()[0]?.engine;
    assert.equal(listing?.state, 'ready');
    // A module with an editor page downloads that page's files with its engine.
    assert.equal(listing.sizeBytes, release.artifacts['darwin-arm64']!.size + (suite.editor?.artifacts['darwin-arm64']?.size ?? 0));
    assert.ok(listing.notices?.some(notice => notice.name === 'LICENSE-MIT'));
    await value(host, 'modules.install', { id: release.id });
    const source = await importFile(host, suite.file, suite.name);
    await work({ root, host, source: source.id, profiles, events: async () => (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line) as Event) });
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
}

async function writeEditorPage(root: string, files: CraftRelease) {
  const folder = join(root, 'engines', files.id, files.version);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'index.html'), '<!doctype html>');
}

function writeLauncher(path: string) {
  return writeFile(path, '#!/bin/sh\nshift 2\nexec "$@"\n', { mode: 0o755 });
}

function recordProfile({ sandbox, profiles }: { sandbox: Sandbox; profiles: string[][] }): Sandbox {
  return { ...sandbox, async wrap(launch, scope) {
    const wrapped = await sandbox.wrap(launch, scope);
    profiles.push([...wrapped.args]);
    return wrapped;
  } };
}

async function finish(host: Host, namespace: string, id: string) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const job = jobResult.parse(await value(host, namespace + '.job.get', { id }));
    if (craftFinalStates.includes(job.state)) return job;
    await wait(10);
  }
  throw new Error('The job did not finish.');
}

const local = { skip: process.platform === 'win32' };
for (const suite of [film, anim]) {
  const { release } = suite;
  test(release.id + ' validates inputs before launch and saves an agent’s typed output as a new Library asset', local, () => withFake(suite, fixture => approval(suite, fixture)));
  test(release.id + ' confines version, inspection and command steps; typed failures get incident IDs only for 5xx', local,
    () => withFake(suite, fixture => confinementAndErrors(suite, fixture)));
  test(release.id + ' fails closed on missing, unsupported and wrongly configured engines', local, () => unavailable(suite));
  test(release.id + ' rejects a wrong pinned version even with an executable in place', local, () => wrongVersion(suite));
  test(release.id + ' lists pinned install and license data on macOS and is unavailable on Linux and Windows', async () => {
    await installerListing(release);
  });
}

async function approval(suite: Suite, { host, source, events, root }: Fixture) {
  const ns = suite.namespace;
  const size = (await events()).length;
  const before = asset.parse(await value(host, 'asset.get', { id: source }));
  const input = { id: randomUUID(), assetId: source, format: suite.format, stripMetadata: suite.namespace !== 'film' };
  const blocked = await host.dispatcher.call({ id: ns + '.run_command', input: { id: input.id, assetId: source,
    steps: [{ command: suite.command, params: { nested: [{ path: '/Library/private.file' }] } }] } }, 'agent');
  assert.ok(!blocked.ok && blocked.code === 'invalid_input', JSON.stringify(blocked));
  assert.equal(host.approvals.list().length, 0);
  assert.equal((await events()).length, size, 'Invalid inputs do not launch an engine command.');
  const started = await host.dispatcher.call({ id: suite.write, input }, 'agent');
  assert.ok(started.ok, JSON.stringify(started));
  assert.deepEqual(host.approvals.list(), []);
  const saved = await finish(host, ns, input.id);
  assert.equal(saved.state, 'succeeded', JSON.stringify(saved));
  const output = asset.parse(await value(host, 'asset.get', { id: input.id }));
  assert.equal(output.mime, suite.expected);
  assert.deepEqual(output.provenance, { sourceIds: [source], operation: suite.write, params: {
    request: {}, steps: [], format: suite.format, engine: { id: suite.release.id + '-cli', version: suite.release.version },
  } });
  assert.deepEqual(asset.parse(await value(host, 'asset.get', { id: source })), before);
  assert.deepEqual(await readFile(host.library.locate(before).path), suite.file);
  if (suite.namespace === 'anim') assert.deepEqual(await readFile(host.library.locate(output).path), cleanGif, 'Filing removes the GIF comment.');
  else assert.deepEqual(saved.notices, [], 'The per-job metadata setting reached Library filing.');
  assert.deepEqual(await readdir(join(root, 'work', 'modules', suite.release.id)), []);
}

async function confinementAndErrors(suite: Suite, fixture: Fixture) {
  const { host, source, events, profiles, root } = fixture;
  const { namespace, release } = suite;
  const inspect = await value(host, namespace + '.inspect', { assetId: source });
  assert.doesNotMatch(JSON.stringify(inspect), new RegExp(root));
  const id = randomUUID();
  const steps = [{ command: suite.command, params: {} }];
  await value(host, namespace + '.run_command', { id, assetId: source, steps });
  const done = await finish(host, namespace, id);
  assert.equal(done.state, 'succeeded', JSON.stringify(done));
  assert.deepEqual(done.engineOutput, [{ command: suite.command, text: '{"name":"Fake document"}' }]);
  await assertFailures({ host, namespace, source });
  await assertSharedTools(suite, fixture);
  for (const launch of (await events()).filter(entry => entry.args)) assert.equal(launch.path, '');
  assertProfiles({ profiles, release, root });
}

async function assertSharedTools({ namespace, command, release }: Suite, { host }: Fixture) {
  const catalog = await value(host, namespace + '.list_commands', { query: command });
  assert.match(JSON.stringify(catalog), new RegExp(release.version.replaceAll('.', '\\.')));
  const entry = await value(host, namespace + '.describe_command', { command });
  assert.match(JSON.stringify(entry), /"params":/);
  const cancel = host.registry.get(namespace + '.job.cancel');
  assert.equal(cancel?.risk, 'write');
  assert.equal(cancel?.approval, undefined);
}

async function assertFailures({ host, namespace, source }: { host: Host; namespace: string; source: string }) {
  for (const status of [422, 503]) {
    const id = randomUUID();
    await value(host, namespace + '.run_command', { id, assetId: source, steps: [{ command: 'test.status_' + status, params: {} }] });
    const failed = await finish(host, namespace, id);
    assert.equal(failed.state, 'failed');
    assert.equal(failed.code, 'busy');
    assert.equal(failed.message, 'Typed failure ' + status);
    if (status === 503) assert.match(failed.errorId ?? '', /^ERR-/);
    else assert.equal(failed.errorId, null);
    assert.deepEqual(failed.resultAssetIds, []);
  }
}

function assertProfiles({ profiles, release, root }: { profiles: string[][]; release: CraftRelease; root: string }) {
  const [version, inspect, ...edits] = profiles;
  assert.ok(version && inspect && edits.length === 3);
  const install = join(root, 'engines', release.id, release.version);
  const exec = join(install, release.id + '-cli');
  assert.deepEqual(version.slice(2), [exec, '--version']);
  for (const args of profiles) assertPolicy({ profile: args[1] ?? '', install, exec });
  assert.deepEqual(writes(version), []);
  const inspectedJob = sessionRoot(inspect, release.id);
  assert.deepEqual(writes(inspect), [join(inspectedJob, 'home')]);
  for (const args of edits) {
    const job = sessionRoot(args, release.id);
    assert.deepEqual(writes(args), [join(job, 'out'), join(job, 'home')]);
  }
}

function assertPolicy({ profile, install, exec }: { profile: string; install: string; exec: string }) {
  assert.match(profile, /^\(deny network\*\)$/m);
  assert.match(profile, /^\(deny file-read\*\)$/m);
  assert.match(profile, /^\(deny file-write\*\)$/m);
  assert.match(profile, /\/System\/Volumes\/Preboot\/Cryptexes\/OS/);
  assert.ok(profile.includes('(allow process-exec (literal "' + exec + '"))'));
  assert.ok(profile.includes('(allow file-read* (subpath "' + install + '")'));
  assert.doesNotMatch(profile, /\/blobs|\/uploads|studio\.sqlite/);
}

function writes(args: string[]) {
  const line = args[1]?.split('\n').find(line => line.startsWith('(allow file-write*')) ?? '';
  return [...line.matchAll(/\(subpath "([^"]+)"\)/g)].map(match => match[1]);
}

function sessionRoot(args: string[], engine: string) {
  const job = dirname((engine === 'anicraft' ? args[5] : args[4]) ?? '');
  const tail = engine === 'anicraft' ? ['mcp', '--automation-read-root', join(job, 'in'), '--automation-write-root', join(job, 'out')]
    : ['--data-dir', join(job, 'home'), 'mcp'];
  assert.deepEqual(args.slice(3), tail);
  assert.ok(args[1]?.includes('(subpath "' + job + '")'));
  return job;
}

async function unavailable({ engine, release }: Suite) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-missing-craft-')));
  const program = join(root, release.id + '-cli');
  const launcher = join(root, 'launcher');
  await writeLauncher(launcher);
  const sandbox = macSandbox({ hidden: [root], launcher, policy: 'staging-only', work: join(root, 'work') });
  const fault = { platform: 'darwin', root, release, confinement: { sandbox } } as const;
  const host = await compose({ ...fault, path: '', parentPid: process.pid, pid: process.pid, windows: false,
    modules: [createEngine(release.id === film.release.id ? film : anim, fault)] });
  try {
    const missing = await call(host, 'modules.install', { id: release.id });
    assert.ok(!missing.ok && missing.code === 'unavailable');
    assert.equal(host.routes.snapshot().installed.length, 0);
    assert.equal(host.registry.has(release.id === 'filmcraft' ? 'film.inspect' : 'anim.inspect'), false);
    const unavailableSandbox = macSandbox({ hidden: [root], policy: 'staging-only', work: join(root, 'work'), launcher: join(root, 'missing'), label: release.id });
    const defaultProgram = join(root, 'engines', release.id, release.version, release.id + '-cli');
    await writeFakeCraft({ id: release.id, version: release.version, executable: defaultProgram, log: join(root, 'log') });
    const configured = engine({ ...fault, override: program });
    assert.match(JSON.stringify(await configured.status(new AbortController().signal)), /No program was found at SANAA_/);
    const relative = engine({ ...fault, override: 'relative-program' });
    assert.match(JSON.stringify(await relative.status(new AbortController().signal)), /must be an absolute path/);
    const unconfined = engine({ ...fault, confinement: { sandbox: unavailableSandbox } });
    assert.match(JSON.stringify(await unconfined.status(new AbortController().signal)), /macOS sandbox/);
    const unsupported = engine({ ...fault, platform: 'win32', override: defaultProgram });
    assert.equal((await unsupported.status(new AbortController().signal)).ready, false);
    await assert.rejects(readFile(join(root, 'log')), { code: 'ENOENT' });
  } finally { await host.close(); await rm(root, { recursive: true, force: true }); }
}

async function wrongVersion({ engine, release }: Suite) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-craft-version-')));
  const program = join(root, release.id + '-cli');
  try {
    const launcher = join(root, 'launcher');
    await writeLauncher(launcher);
    await writeFakeCraft({ id: release.id, version: '0.0.0', log: join(root, 'log'), executable: program });
    const sandbox = macSandbox({ hidden: [root], launcher, policy: 'staging-only', work: join(root, 'work'), programFileOnly: true });
    const adapter = engine({ release, root, platform: 'darwin', override: program, confinement: { sandbox } });
    const status = await adapter.status(new AbortController().signal);
    assert.ok(!status.ready && status.message.includes(release.version));
  } finally { await rm(root, { recursive: true, force: true }); }
}

async function installerListing(release: CraftRelease) {
  assert.equal(release.sandbox, 'staging-only');
  const root = tmpdir();
  for (const platform of ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64'] as const) {
    const installer = createEngineInstaller({ root, platform });
    assert.equal(installer.supports(release), platform !== 'win32-x64');
    assert.deepEqual(installer.build(release), release.artifacts[platform]);
  }
}

test('FilmCraft follows concat source order, checks trim bounds and stages only host-resolved OTIO media', local, () => withFake(film, filmWorkflow));

async function filmWorkflow({ host, source, events }: Fixture) {
  const second = await importFile(host, video, 'Second.mp4');
  const concat = await queueFilm(host, 'film.concat', { assetIds: [second.id, source], format: 'prores' });
  assert.equal(concat.state, 'succeeded', JSON.stringify(concat));
  const joined = asset.parse(await value(host, 'asset.get', { id: concat.id }));
  assert.equal(joined.mime, 'video/quicktime');
  assert.deepEqual(joined.provenance?.sourceIds, [second.id, source]);
  assert.deepEqual((await events()).find(entry => entry.id === 'file.newSequenceFromClip')?.params?.items, [1, 2]);
  const trim = await queueFilm(host, 'film.trim', { assetId: source, startSeconds: 0, endSeconds: 2 });
  assert.equal(trim.code, 'invalid_input');
  assert.equal(trim.errorId, null);
  const project = await importFile(host, Buffer.from(linkedProject(source)), 'Project.otio');
  const rendered = await queueFilm(host, 'film.export', { assetId: project.id, format: 'h264' });
  assert.equal(rendered.state, 'succeeded', JSON.stringify(rendered));
  const output = asset.parse(await value(host, 'asset.get', { id: rendered.id }));
  assert.deepEqual(output.provenance?.sourceIds, [project.id, source]);
  const { project: staged = '' } = (await events()).find(entry => entry.project) ?? {};
  assert.match(staged, /in\/media-1\.mp4/);
  assert.doesNotMatch(staged, /ambient\.mp4/);
  const native = await importFile(host, Buffer.from('{"format":"filmcraft.project","schema_version":19,"project":{}}'), 'Project.fcproj');
  const exported = await queueFilm(host, 'film.export', { assetId: native.id, format: 'dnxhr', sequence: 9 });
  assert.equal(exported.state, 'succeeded', JSON.stringify(exported));
}

async function queueFilm(host: Host, tool: string, input: object) {
  const id = randomUUID();
  await value(host, tool, { ...input, id });
  return finish(host, 'film', id);
}

function linkedProject(source: string) {
  const base = { name: 'linked', metadata: {}, markers: [] };
  return otio.write({ name: base.name, metadata: base.metadata, globalStart: null, stack: base, tracks: [{ ...base, kind: 'Video', items: [{ ...base,
    kind: 'clip', metadata: { sanaa: { assetId: source } }, range: { start: { value: 0, rate: 24 }, duration: { value: 24, rate: 24 } },
    reference: { key: 'DEFAULT_MEDIA', name: 'clip', availableRange: null, metadata: {}, targetUrl: '/private/ambient.mp4' },
  }] }] });
}


test('AniCraft files PNG, APNG and WebP exports and an editable command result', local, () => withFake(anim, animationFormats));

async function animationFormats({ host, source, events }: Fixture) {
  const formats = [['png', 'image/png', { frame: 0 }], ['apng', 'image/png', { from: 0, to: 1 }], ['webp', 'image/webp', { loop: 2 }]] as const;
  for (const [format, mime, options] of formats) {
    const id = randomUUID();
    await value(host, 'anim.export', { id, assetId: source, format, ...options });
    const job = await finish(host, 'anim', id);
    assert.equal(job.state, 'succeeded', JSON.stringify(job));
    const output = asset.parse(await value(host, 'asset.get', { id }));
    assert.equal(output.mime, mime);
    assert.ok((await events()).some(event => event.id === 'file.export_' + format));
  }
  const id = randomUUID();
  await value(host, 'anim.run_command', { id, assetId: source, steps: [{ command: 'doc.info', params: {} }] });
  assert.equal((await finish(host, 'anim', id)).state, 'succeeded');
  const document = asset.parse(await value(host, 'asset.get', { id }));
  assert.equal(document.mime, 'application/x-craft-project');
  assert.equal(document.provenance?.operation, 'anim.run_command');
  await value(host, 'anim.inspect', { assetId: id });
}

test('a cached version cannot make FilmCraft ready after the sandbox launcher disappears', local, () => withFake(film, async ({ root, host, source, events }) => {
  const prior = (await events()).length;
  await rm(join(root, 'sandbox-launcher'));
  const refused = await call(host, 'film.inspect', { assetId: source });
  assert.ok(!refused.ok && refused.code === 'unavailable');
  assert.match(refused.message, /macOS sandbox/);
  assert.equal((await events()).length, prior);
}));
