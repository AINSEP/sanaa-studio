import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { asset, craftFinalStates, mediaKindOf, moduleListing, type CraftRelease } from '@sanaa/contracts';
import { documentJob } from '@sanaa/craft/document';
import { soundcraftModule, soundcraftRelease } from '@sanaa/soundcraft';
import { texturecraftModule, texturecraftRelease } from '@sanaa/texturecraft';
import { macSandbox } from '../src/adapters/craft/sandbox.js';
import { createSoundcraftEngine } from '../src/adapters/soundcraft/engine.js';
import { createTexturecraftEngine } from '../src/adapters/texturecraft/engine.js';
import { compose } from '../src/composition/index.js';

type Host = Awaited<ReturnType<typeof compose>>;
const fixture = fileURLToPath(new URL('./fixtures/library-craft.mjs', import.meta.url));
const wav = Buffer.from('UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQQAAAAAAAAA', 'base64');
const project = Buffer.from('504b0304140000000000000021000000000000000000000000000c00000070726f6a6563742e6a736f6e', 'hex');
const variants = [
  { release: soundcraftRelease, namespace: 'sound', source: wav, name: 'Source.wav', command: 'session.inspect' },
  { release: texturecraftRelease, namespace: 'texture', source: project, name: 'Source.tcraft', command: 'project.inspect' },
] as const;
type Variant = typeof variants[number];
const posix = { skip: process.platform === 'win32' };

const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');

async function value(host: Host, id: string, input: unknown) {
  const response = await call(host, id, input);
  assert.ok(response.ok, JSON.stringify(response));
  return response.value;
}

async function importAsset(host: Host, source: Buffer, name: string) {
  const { uploadId } = await host.files.stage(source, { name });
  return asset.parse(await value(host, 'asset.import', { uploadId, name, id: randomUUID(), folderId: null }));
}

async function settle(host: Host, tool: string, id: string) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const job = documentJob.parse(await value(host, tool, { id }));
    if (craftFinalStates.includes(job.state)) return job;
    await wait(15);
  }
  throw new Error('The fake Craft job did not finish.');
}

async function script(path: string, args: string[]) {
  const quote = (argument: string) => "'" + argument.replaceAll("'", "'\\''") + "'";
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, '#!/bin/sh\nexec ' + [process.execPath, fixture, ...args].map(quote).join(' ') + ' "$@"\n', { mode: 0o755 });
}

type Extract = Parameters<typeof createSoundcraftEngine>[0]['extract'];
type FakeOptions = { root: string; launcher?: string; version?: string; missing?: boolean; override?: string; extract?: Extract };
async function fakeSetup(release: CraftRelease, options: FakeOptions) {
  const { root } = options;
  const program = join(root, 'engines', release.id, release.version, release.id + '-cli');
  const calls = join(root, 'engine-calls');
  const launches = join(root, 'sandbox-launches');
  const launcher = options.launcher ?? join(root, 'test-sandbox');
  if (!options.launcher) await script(launcher, ['sandbox', launches]);
  if (!options.missing) await script(program, [release.id, options.version ?? release.version, calls]);
  const sandbox = macSandbox({ hidden: [root], home: join(root, 'other-files'), policy: 'staging-only', work: join(root, 'work'),
    programFileOnly: options.override !== undefined, launcher, label: release.id });
  const engineOptions = { root, release, override: options.override, platform: 'darwin' as const,
    confinement: { sandbox, memory: () => undefined } };
  const sound = createSoundcraftEngine({ ...engineOptions, extract: options.extract ?? unexpectedVideo });
  const texture = createTexturecraftEngine(engineOptions);
  const customEngine = options.override !== undefined;
  const engine = release.id === 'soundcraft' ? sound : texture;
  const definition = release.id === 'soundcraft' ? soundcraftModule({ engine: sound, customEngine }) : texturecraftModule({ engine: texture, customEngine });
  return { definition, engine, program, launches, calls };
}

function unexpectedVideo() {
  return Promise.reject(new Error('Unexpected video input.'));
}

type FakeSetup = Awaited<ReturnType<typeof fakeSetup>>;
async function withModule(variant: Variant, work: (host: Host, fake: FakeSetup & { root: string }) => Promise<void>, options: Omit<FakeOptions, 'root'> = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-library-craft-')));
  try {
    const fake = await fakeSetup(variant.release, { ...options, root });
    const host = await compose({ root, windows: false, path: '', parentPid: process.pid, pid: process.pid, modules: [fake.definition] });
    try { await work(host, { ...fake, root }); }
    finally { await host.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
}

async function records<T>(path: string): Promise<T[]> {
  const data = await readFile(path, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  return data.trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as T);
}

for (const variant of variants) {
  const { release, namespace, command } = variant;
  test(release.id + ' refuses unsafe input before launch and files an agent edit with provenance', posix, () => withModule(variant, async (host, fake) => {
    await value(host, 'modules.install', { id: release.id });
    assert.ok(host.routes.snapshot().routes.some(route => route.path === '/modules/' + release.id + '/edit'));
    await checkCatalog(host, variant);
    const initialCalls = await records(fake.calls);
    const source = await importAsset(host, variant.source, variant.name);
    const id = namespace + '.run_command';
    const request = { id: randomUUID(), assetId: source.id, steps: [{ command, params: { location: '/private/other-file' } }] };
    const refused = await host.dispatcher.call({ id, input: request }, 'agent');
    assert.ok(!refused.ok && refused.code === 'invalid_input');
    assert.match(refused.message, /absolute path|staged relative reference/);
    assert.deepEqual(await records(fake.calls), initialCalls);
    const input = { ...request, steps: [{ command, params: {} }] };
    const started = await host.dispatcher.call({ id, input }, 'agent');
    assert.ok(started.ok);
    assert.deepEqual(host.approvals.list(), []);
    await checkPublication({ host, fake, variant, source, requestId: input.id });
    await checkCancelTool(host, namespace, input.id);
  }));

  test(release.id + ' typed 422 and 503 failures keep their message and code through the job', posix, () => withModule(variant, async (host, fake) => {
    await value(host, 'modules.install', { id: release.id });
    const source = await importAsset(host, variant.source, variant.name);
    const { params } = await value(host, namespace + '.describe_command', { command }) as { params: string };
    for (const status of [422, 503]) {
      const id = randomUUID();
      await value(host, namespace + '.run_command', { id, assetId: source.id, steps: [{ command, params: { fakeStatus: status } }] });
      const job = await settle(host, namespace + '.job.get', id);
      assert.equal(job.state, 'failed');
      // A refused step (422) also says what the command takes.
      assert.equal(job.message, 'Fake engine said ' + status + '.' + (status === 422 ? '\n' + command + ' takes: ' + params : ''));
      assert.equal(job.code, status === 503 ? 'unavailable' : 'invalid_input');
      assert.equal(Boolean(job.errorId?.startsWith('ERR-')), status === 503);
      assert.deepEqual(job.resultAssetIds, []);
    }
    assert.deepEqual(await readdir(join(fake.root, 'work', 'modules', release.id)), []);
  }));

  test(release.id + ' without a program stays unavailable and publishes no tools or page', posix, () => withModule(variant, async (host, fake) => {
    const response = await call(host, 'modules.install', { id: release.id });
    assert.ok(!response.ok && response.code === 'unavailable');
    assert.match(response.message, /is not installed/);
    assert.ok(!host.registry.has(namespace + '.inspect'));
    assert.ok(!host.routes.snapshot().routes.some(route => route.path.startsWith('/modules/' + release.id + '/')));
    assert.deepEqual(await records(fake.launches), []);
  }, { missing: true }));

  test(release.id + ' refuses an absolute wrong override despite a default install', posix, () => withModule(variant, async (host, fake) => {
    const response = await call(host, 'modules.install', { id: release.id });
    assert.ok(!response.ok && response.code === 'unavailable');
    assert.match(response.message, /Fix the path and restart Sanaa/);
    assert.deepEqual(await records(fake.launches), []);
  }, { override: join(tmpdir(), randomUUID(), 'bad-override') }));

  test(release.id + ' reports a missing sandbox without starting the program', posix, () => withModule(variant, async (host, fake) => {
    const status = await fake.engine.status(AbortSignal.timeout(1000));
    assert.ok(!status.ready);
    assert.match(status.message, /sandbox/);
    const response = await call(host, 'modules.install', { id: release.id });
    assert.ok(!response.ok && response.code === 'unavailable');
    assert.deepEqual(await records(fake.calls), []);
  }, { launcher: join(tmpdir(), randomUUID(), 'missing-sandbox') }));

  test(release.id + ' requires the pinned program version', posix, () => withModule(variant, async (_host, fake) => {
    const status = await fake.engine.status(AbortSignal.timeout(5000));
    assert.ok(!status.ready);
    assert.match(status.message, /9\.0\.0 is unsupported/);
    const launches = await records<{ args: string[] }>(fake.launches);
    assert.deepEqual(launches.map(launch => launch.args), [['--version']]);
  }, { version: '9.0.0' }));
}

async function checkCatalog(host: Host, { namespace, command, release }: Variant) {
  const described = await value(host, namespace + '.describe_command', { command });
  assert.ok(described && typeof described === 'object' && 'catalog' in described && described.catalog === release.version);
  await checkEmptySearch(host, namespace);
}

/** A search nothing answers: sound adds its own hint about plug-ins, texture has none; a later page adds no note. */
async function checkEmptySearch(host: Host, namespace: string) {
  const id = namespace + '.list_commands';
  const { note } = await value(host, id, { query: 'zzzz' }) as { note: string };
  if (namespace === 'sound') {
    assert.match(note, /^No command matches these words\. EQ, compression .* engine\.plugins /);
    assert.match(host.registry.get(id)?.usageNotes ?? '', /audiosuite\.process/);
  } else assert.equal(note, 'No command matches these words. Try other words, or list without a query.');
  const later = await value(host, id, { query: 'zzzz', cursor: 'a' }) as object;
  assert.ok(!('note' in later) && !('best' in later), JSON.stringify(later));
}

async function checkCancelTool(host: Host, namespace: string, id: string) {
  const tool = namespace + '.job.cancel';
  const asked = await host.dispatcher.call({ id: tool, input: { id } }, 'agent');
  assert.ok(asked.ok);
  const result = documentJob.parse(asked.value);
  assert.equal(result.state, 'succeeded');
}

type PublicationCheck = { host: Host; fake: FakeSetup & { root: string }; variant: Variant; source: ReturnType<typeof asset.parse>; requestId: string };
async function checkPublication({ host, fake, variant, source, requestId }: PublicationCheck) {
  const job = await settle(host, variant.namespace + '.job.get', requestId);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.deepEqual(job.resultAssetIds, [requestId]);
  const created = asset.parse(await value(host, 'asset.get', { id: requestId }));
  assert.equal(created.mime, source.mime);
  assert.deepEqual(created.provenance?.sourceIds, [source.id]);
  assert.equal(created.provenance?.operation, variant.namespace + '.run_command');
  assert.deepEqual(created.provenance?.params, {
    request: {}, steps: [{ command: variant.command, params: {} }], format: variant.namespace === 'sound' ? 'wav' : 'tcraft',
    engine: { id: variant.release.id + '-cli', version: variant.release.version },
  });
  assert.deepEqual(await readFile(host.library.locate(source).path), variant.source);
  assert.deepEqual(await readdir(join(fake.root, 'work', 'modules', variant.release.id)), []);
  await checkScope(fake);
}

type LaunchRecord = { profile: string; program: string; args: string[] };
async function checkScope(fake: FakeSetup & { root: string }) {
  const [version, edit, ...extra] = await records<LaunchRecord>(fake.launches);
  assert.ok(version && edit);
  assert.deepEqual(extra, []);
  assert.deepEqual(version.args, ['--version']);
  const input = edit.args.find(argument => argument.endsWith('/in'));
  assert.ok(input);
  const stage = dirname(input);
  assert.ok(stage.startsWith(join(fake.root, 'work', 'modules')));
  for (const launch of [version, edit]) {
    assert.equal(launch.program, fake.program);
    assert.match(launch.profile, /\(deny network\*\)/);
    assert.match(launch.profile, /\(deny file-read\*\)/);
    assert.match(launch.profile, /\(deny file-write\*\)/);
    assert.match(launch.profile, /\(deny process-exec\*\)/);
    assert.ok(launch.profile.includes('(subpath "' + dirname(fake.program) + '")'));
    assertPrivateReads(launch.profile, fake.root);
  }
  assert.ok(!version.profile.includes(stage));
  const versionWrites = version.profile.split('\n').find(rule => rule.startsWith('(allow file-write*'));
  assert.ok(versionWrites);
  assert.doesNotMatch(versionWrites, /\(subpath /);
  for (const device of ['/dev/null', '/dev/zero', '/dev/dtracehelper']) assert.ok(versionWrites.includes(device));
  const writeRules = edit.profile.split('\n').find(rule => rule.startsWith('(allow file-write*'));
  assert.deepEqual([...writeRules?.matchAll(/\(subpath "([^"]+)"\)/g) ?? []].map(match => match[1]), [join(stage, 'out'), join(stage, 'home')]);
  assert.ok(edit.profile.includes('(allow file-read*') && edit.profile.includes('(subpath "' + stage + '")'));
}

function assertPrivateReads(profile: string, root: string) {
  const readGrants = profile.split('\n').filter(rule => rule.startsWith('(allow file-read*'));
  for (const name of ['blobs', 'other-files']) {
    assert.ok(readGrants.every(rule => !rule.includes('(subpath "' + join(root, name) + '")')));
  }
  const readDenials = profile.split('\n').filter(rule => rule.startsWith('(deny file-read*'));
  assert.ok(readDenials.some(rule => rule.includes('(subpath "' + join(root, 'other-files') + '")')));
}

test('SoundCraft typed trim, mix, export and inspect call the intended commands', posix, () => withModule(variants[0], async (host, fake) => {
  await value(host, 'modules.install', { id: 'soundcraft' });
  const { id: assetId } = await importAsset(host, wav, 'Source.wav');
  const inspected = await value(host, 'sound.inspect', { assetId, detail: 'full' });
  assert.deepEqual(inspected, { assetId, engineOutput: [{ command: 'session.inspect', text: '{"operation":"session.inspect"}' }] });
  for (const [tool, args] of [
    ['sound.trim', { clip: 13, end: { seconds: 0.1 } }],
    ['sound.mix', { db: -6 }],
    ['sound.export', { format: 'wav', bit_depth: '24', dither: true }],
  ] as const) {
    const id = randomUUID();
    await value(host, tool, { assetId, id, ...args });
    assert.equal((await settle(host, 'sound.job.get', id)).state, 'succeeded');
  }
  const calls = await records<{ operation: string; args: { params?: Record<string, unknown> } }>(fake.calls);
  assert.deepEqual(calls.find(call => call.operation === 'edit.select')?.args.params, { tracks: [7] });
  assert.deepEqual(calls.find(call => call.operation === 'edit.trim_clip')?.args.params, { clip: 13, end: { seconds: 0.1 } });
  const trimmed = calls.find(call => call.operation === 'file.bounce_mix')?.args.params;
  assert.ok(trimmed);
  assert.equal(trimmed.start, 100);
  assert.equal(trimmed.end, 4800);
  assert.deepEqual(calls.find(call => call.operation === 'mix.volume')?.args.params, { db: -6 });
  assert.equal(calls.filter(call => call.operation === 'file.bounce_mix').at(-1)?.args.params?.bit_depth, '24');
}));

test('SoundCraft bounces a centred mono sound from a mono bus, so it keeps its level', posix, () => withModule(variants[0], async (host, fake) => {
  await value(host, 'modules.install', { id: 'soundcraft' });
  const { id: assetId } = await importAsset(host, wav, 'Source.wav');
  const id = randomUUID();
  await value(host, 'sound.export', { id, assetId, format: 'wav' });
  assert.equal((await settle(host, 'sound.job.get', id)).state, 'succeeded');
  const calls = await records<{ operation: string; args: { params?: Record<string, unknown> } }>(fake.calls);
  assert.equal(calls.find(call => call.operation === 'file.bounce_mix')?.args.params?.source, 'Studio mono');
}));

test('SoundCraft preserves a plain-text trim refusal without an incident', posix, () => withModule(variants[0], async host => {
  await value(host, 'modules.install', { id: 'soundcraft' });
  const { id: assetId } = await importAsset(host, wav, 'Source.wav');
  const id = randomUUID();
  await value(host, 'sound.trim', { id, assetId, clip: 13, start: 42 });
  const job = await settle(host, 'sound.job.get', id);
  assert.equal(job.state, 'failed');
  assert.equal(job.code, 'invalid_input');
  assert.equal(job.message, 'Clip trim data is unavailable.');
  assert.equal(job.errorId, null);
}));

const fakeExtract: Extract = async ({ source, session }) => {
  await session.stage({ source, name: 'video.mp4' });
  const output = session.output('extracted.wav');
  await writeFile(output, wav);
  return session.useOutput({ path: output, mime: 'audio/wav', name: 'extracted.wav' });
};

test('SoundCraft receives only the validated audio from a Library video', posix, () => withModule(variants[0], async host => {
  await value(host, 'modules.install', { id: 'soundcraft' });
  const video = await importAsset(host, Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex'), 'Source.mp4');
  const id = randomUUID();
  await value(host, 'sound.export', { id, assetId: video.id, format: 'wav' });
  assert.equal((await settle(host, 'sound.job.get', id)).state, 'succeeded');
  const created = asset.parse(await value(host, 'asset.get', { id }));
  assert.deepEqual(created.provenance?.sourceIds, [video.id]);
}, { extract: fakeExtract }));

test('TextureCraft generates a reusable Library project, inspects it and exports multiple maps', posix, () => withModule(variants[1], async (host, fake) => {
  await value(host, 'modules.install', { id: 'texturecraft' });
  const id = randomUUID();
  await value(host, 'texture.generate', { id, name: 'Sphere 256', mesh: 'plane', resolution: 128, stripMetadata: false });
  const generatedJob = await settle(host, 'texture.job.get', id);
  assert.equal(generatedJob.state, 'succeeded');
  assert.deepEqual(generatedJob.notices, []);
  const generated = asset.parse(await value(host, 'asset.get', { id }));
  assert.equal(generated.mime, 'application/x-craft-project');
  assert.deepEqual(generated.provenance?.sourceIds, []);
  assert.equal(mediaKindOf(generated.mime), 'project');
  assert.equal(generated.name, 'Sphere 256.tcraft');
  assert.deepEqual(await value(host, 'texture.inspect', { assetId: id }),
    { assetId: id, engineOutput: [{ command: 'project.inspect', text: '{"operation":"project.inspect"}' }] });
  const exportId = randomUUID();
  await value(host, 'texture.export', { id: exportId, assetId: id, format: 'png', ts: 'all', size: 128, stripMetadata: false });
  const job = await settle(host, 'texture.job.get', exportId);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.equal(job.resultAssetIds.length, 2);
  assert.deepEqual(job.notices, []);
  for (const outputId of job.resultAssetIds) {
    const image = asset.parse(await value(host, 'asset.get', { id: outputId }));
    assert.equal(image.mime, 'image/png');
    assert.deepEqual(image.provenance?.sourceIds, [id]);
  }
  await checkWorkspacePaths(fake.calls);
  const editId = randomUUID();
  await value(host, 'texture.run_command', { id: editId, assetId: id, steps: [{ command: 'project.inspect', params: {} }] });
  assert.equal((await settle(host, 'texture.job.get', editId)).state, 'succeeded');
  // The project's own extension does not end up in the middle of names made from it.
  assert.equal(asset.parse(await value(host, 'asset.get', { id: editId })).name, 'Sphere 256-texture.tcraft');
  const unnamed = randomUUID();
  await value(host, 'texture.generate', { id: unnamed, mesh: 'cube', resolution: 128 });
  assert.equal((await settle(host, 'texture.job.get', unnamed)).state, 'succeeded');
  assert.equal(asset.parse(await value(host, 'asset.get', { id: unnamed })).name, 'TextureCraft project.tcraft');
}));

async function checkWorkspacePaths(log: string) {
  const calls = await records<{ operation: string; args: { path?: string; dir?: string } }>(log);
  for (const [operation, key] of [['project_save', 'path'], ['textures_export', 'dir']] as const) {
    const targets = calls.filter(call => call.operation === operation).map(call => call.args[key]);
    assert.equal(targets.length, 2);
    const [absolute, relative] = targets;
    assert.match(absolute ?? '', /\/out\/[^/]+$/);
    assert.equal(relative, absolute?.split('/').at(-1));
  }
}

function checkListing(listings: Array<ReturnType<typeof moduleListing.parse>>, release: { id: string; version: string }) {
  const engine = listings.find(item => item.id === release.id)?.engine;
  const available = process.platform === 'linux' && process.arch === 'x64';
  assert.equal(engine?.state, available ? 'absent' : 'unavailable_platform');
  assert.equal(engine?.version, release.version);
  assert.ok(engine?.notices?.some(notice => notice.name === 'LICENSE-MIT'));
}

test('production lists both pinned releases on Linux x64 and reports unavailable without a native pin', { skip: process.platform === 'darwin' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-craft-catalog-'));
  try {
    const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: process.platform === 'win32' });
    try {
      const listings = host.modules.catalog().map(listing => moduleListing.parse(listing));
      for (const variant of variants) checkListing(listings, variant.release);
    } finally { await host.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});
