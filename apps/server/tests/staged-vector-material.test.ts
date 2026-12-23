import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { asset, craftFinalStates, moduleListing, type ModuleDefinition } from '@sanaa/contracts';
import { documentJob } from '@sanaa/craft/document';
import { materialcraftModule, materialcraftRelease } from '@sanaa/materialcraft';
import { vectorcraftModule, vectorcraftRelease } from '@sanaa/vectorcraft';
import { macSandbox, type Launch, type SandboxScope } from '../src/adapters/craft/sandbox.js';
import { createMaterialcraftEngine } from '../src/adapters/materialcraft/engine.js';
import { createVectorcraftEngine } from '../src/adapters/vectorcraft/engine.js';
import { compose } from '../src/composition/index.js';
import { productionModules } from '../src/composition/modules.js';

const fixture = fileURLToPath(new URL('./fixtures/staged-craft.mjs', import.meta.url));
const materialBytes = await readFile(new URL('./fixtures/material-project.mcraft', import.meta.url));
const vectorBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>');
const configurations = [
  { ns: 'vector', release: vectorcraftRelease, create: createVectorcraftEngine, bytes: vectorBytes, name: 'source.svg', step: 'shape.rectangle' },
  { ns: 'material', release: materialcraftRelease, create: createMaterialcraftEngine, bytes: materialBytes, name: 'source.mcraft', step: 'graph.comment.add' },
] as const;

type Config = typeof configurations[number];
type Host = Awaited<ReturnType<typeof compose>>;
type Profile = { launch: Launch; scope: SandboxScope; profile: string };
type Fake = { root: string; program: string; profiles: Profile[]; module: ModuleDefinition };
const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
const ask = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'agent');

async function value(host: Host, id: string, input: unknown) {
  const outcome = await call(host, id, input);
  assert.ok(outcome.ok, id + ': ' + JSON.stringify(outcome));
  return outcome.value;
}

async function settle(host: Host, config: Config, id: string) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const job = documentJob.parse(await value(host, config.ns + '.job.get', { id }));
    if (craftFinalStates.includes(job.state)) return job;
    await wait(10);
  }
  throw new Error('Fake engine did not finish.');
}

async function fakeEngine(root: string, config: Config): Promise<Fake> {
  const profiles: Profile[] = [];
  const { id, version } = config.release;
  const install = join(root, 'engines', id, version);
  const program = join(install, id + '-cli');
  await mkdir(install, { recursive: true });
  await writeFile(program, '#!/bin/sh\nexec "' + process.execPath + '" "' + fixture + '" ' + id + ' ' + version + ' "$@"\n', { mode: 0o755 });
  const mac = macSandbox({ policy: 'staging-only', work: join(root, 'work'), hidden: [root], launcher: process.execPath });
  const options = { root, platform: 'darwin' as const, confinement: { sandbox: {
    async wrap(launch: Launch, scope: SandboxScope) {
      const wrapped = await mac.wrap(launch, scope);
      profiles.push({ launch, scope, profile: wrapped.args[1] ?? '' });
      // The test only runs the fixture program. Linux cannot apply the macOS profile.
      assert.equal(launch.command, program);
      return launch;
    },
    ready: mac.ready,
    refusal: mac.refusal,
  } } };
  const module = config.ns === 'vector'
    ? vectorcraftModule({ engine: createVectorcraftEngine({ ...options, release: config.release }) })
    : materialcraftModule({ engine: createMaterialcraftEngine({ ...options, release: config.release }) });
  return { root, program, profiles, module };
}

async function withHost(config: Config, run: (test: Fake & { host: Host; assetId: string }) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-staged-craft-')));
  try {
    const fake = await fakeEngine(root, config);
    const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [fake.module] });
    try {
      await value(host, 'modules.install', { id: config.release.id });
      const { uploadId } = await host.files.stage(config.bytes, { name: config.name });
      const source = asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name: config.name, folderId: null }));
      await run({ ...fake, host, assetId: source.id });
    } finally { await host.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
}

function commandRequest(assetId: string, command: string, params: object) {
  return { id: randomUUID(), assetId, steps: [{ command, params }] };
}

for (const config of configurations) {
  const { id, version } = config.release;
  const tool = config.ns + '.run_command';
  test(id + ' refuses dirty steps and saves a staged copy for a valid agent edit', { skip: process.platform === 'win32' }, () =>
    withHost(config, async ({ host, assetId, profiles, program, root }) => {
      const rejected = await ask(host, tool, commandRequest(assetId, config.step, { nested: [{ name: '/etc/passwd' }] }));
      assert.ok(!rejected.ok && rejected.code === 'invalid_input');
      assert.deepEqual(host.approvals.list(), []);
      const input = commandRequest(assetId, config.step, { text: 'Literal /etc/passwd and https://example.com' });
      assert.equal(profiles.length, 1, 'Only the install-time version check ran before the valid request.');
      assert.ok((await ask(host, tool, input)).ok);
      assert.deepEqual(host.approvals.list(), []);
      const job = await settle(host, config, input.id);
      assert.equal(job.state, 'succeeded', JSON.stringify(job));
      assert.deepEqual(job.resultAssetIds, [input.id]);
      await checkCopy({ host, assetId, config, input });
      checkScopes({ profiles, program, root });
      assert.deepEqual(await readdir(join(root, 'work', 'modules', id)), []);
    }));

  test(id + ' keeps typed 503 and 422 codes and messages, with an incident for 503', { skip: process.platform === 'win32' }, () =>
    withHost(config, async ({ host, assetId }) => {
      for (const status of [503, 422]) {
        const input = commandRequest(assetId, 'test.failure', { status });
        await value(host, tool, input);
        const job = await settle(host, config, input.id);
        assert.equal(job.state, 'failed');
        // A refused step also names the closest ids, when the pinned catalog has any for the fake one.
        if (status === 422 && config.ns === 'vector') assert.match(job.message ?? '', /^Exact fake engine refusal\.\nClosest ids: [^\n]+\.$/);
        else assert.equal(job.message, 'Exact fake engine refusal.');
        assert.equal(job.code, status === 503 ? 'unavailable' : 'invalid_input');
        assert.equal(job.errorId?.startsWith('ERR-') ?? false, status === 503);
        assert.deepEqual(job.resultAssetIds, []);
      }
    }));

  test(id + ' rejects mismatched source bytes before launching a job', { skip: process.platform === 'win32' }, () =>
    withHost(config, async ({ host, assetId, profiles }) => {
      const asset = await host.library.get(assetId);
      await writeFile(host.library.locate(asset).path, Buffer.alloc(asset.bytes));
      const input = commandRequest(assetId, config.step, {});
      await value(host, tool, input);
      const job = await settle(host, config, input.id);
      assert.equal(job.state, 'failed');
      assert.equal(job.code, 'invalid_input');
      assert.deepEqual(job.resultAssetIds, []);
      assert.equal(profiles.length, 1, 'Only the install-time version check ran.');
    }));

  test(id + ' exposes command descriptions and cancels a running job', { skip: process.platform === 'win32' }, () =>
    withHost(config, async ({ host, assetId, profiles }) => {
      assert.ok(await value(host, config.ns + '.describe_command', { command: config.step }));
      const input = commandRequest(assetId, 'test.wait', {});
      await value(host, tool, input);
      const deadline = AbortSignal.timeout(5_000);
      while (profiles.length < 2) await wait(10, undefined, { signal: deadline });
      const cancel = config.ns + '.job.cancel';
      const asked = await ask(host, cancel, { id: input.id });
      assert.ok(asked.ok);
      assert.deepEqual(host.approvals.list(), []);
      const job = await settle(host, config, input.id);
      assert.equal(job.state, 'cancelled');
      assert.deepEqual(job.resultAssetIds, []);
    }));

  test(id + ' refuses a missing program, broken override, unsupported version and missing sandbox', { skip: process.platform === 'win32' }, async () => {
    const root = await mkdtemp(join(tmpdir(), 'sanaa-unavailable-craft-'));
    try {
      const signal = AbortSignal.timeout(10_000);
      const sandbox = macSandbox({ policy: 'staging-only', hidden: [root], launcher: process.execPath });
      const engine = config.create({ root, platform: 'darwin', release: config.release, confinement: { sandbox } });
      assert.deepEqual(await engine.status(signal), { ready: false, message: (id === 'vectorcraft' ? 'VectorCraft' : 'MaterialCraft') + ' is not installed. Install it from the Modules tab.' });
      await wrongPrograms(config, { root, signal, version });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
}

async function checkCopy({ host, assetId, config, input }: {
  host: Host; assetId: string; config: Config; input: ReturnType<typeof commandRequest>;
}) {
  const source = await host.library.get(assetId);
  const result = await host.library.get(input.id);
  assert.notEqual(source.id, result.id);
  assert.deepEqual(await readFile(host.library.locate(source).path), config.bytes);
  assert.deepEqual(result.provenance, {
    sourceIds: [assetId], operation: config.ns + '.run_command',
    params: { request: config.ns === 'vector' ? { format: 'svg' } : {}, steps: input.steps, format: config.ns === 'vector' ? 'svg' : 'mcraft',
      engine: { id: config.release.id + '-cli', version: config.release.version } },
  });
}

function checkScopes({ profiles, program, root }: { profiles: Profile[]; program: string; root: string }) {
  const [version, headless] = profiles;
  assert.equal(profiles.length, 2);
  assert.ok(version && headless);
  assert.deepEqual(version.launch.args, ['--version']);
  assert.deepEqual(version.scope, { readable: [], writable: [] });
  const [staging] = headless.scope.readable;
  assert.ok(staging && staging.startsWith(join(root, 'work', 'modules') + '/'));
  assert.equal(headless.scope.staging, staging);
  assert.deepEqual(headless.scope.writable, [join(staging, 'out'), join(staging, 'home')]);
  for (const launch of profiles) {
    assert.match(launch.profile, /\(deny network\*\)/);
    assert.match(launch.profile, /\(deny file-read\*\)/);
    assert.match(launch.profile, /\(deny file-write\*\)/);
    assert.ok(launch.profile.includes('(allow process-exec (literal "' + program + '"))'));
    assert.ok(launch.profile.includes('(subpath "' + dirname(program) + '")'));
    assert.ok(!launch.profile.includes('(subpath "' + join(root, 'media') + '")'));
  }
  assert.ok(!version.profile.includes(staging));
}

async function wrongPrograms(config: Config, { root, signal, version }: { root: string; signal: AbortSignal; version: string }) {
  const { id } = config.release;
  const fake = await fakeEngine(await realpath(root), config);
  const available = macSandbox({ policy: 'staging-only', hidden: [root], launcher: process.execPath });
  const fallback = config.create({ root, platform: 'darwin', release: config.release, override: join(root, 'missing'), confinement: { sandbox: available } });
  assert.match((await fallback.status(signal) as { message: string }).message, /No program was found at SANAA_/);
  const sandbox = macSandbox({ policy: 'staging-only', hidden: [root], launcher: join(root, 'no-sandbox') });
  const blocked = config.create({ root, platform: 'darwin', release: config.release, confinement: { sandbox } });
  assert.match((await blocked.status(signal) as { message: string }).message, /runs only inside the macOS sandbox/);
  await writeFile(fake.program, '#!/bin/sh\nprintf "%s\\n" "' + id + '-cli 9.9.9"\n');
  const simulated = config.create({ root, platform: 'darwin', release: config.release, confinement: { sandbox: {
    wrap: async launch => launch, refusal: () => undefined,
  } } });
  const status = await simulated.status(signal);
  assert.ok(!status.ready && status.message.includes('Install version ' + version));
}

test('MaterialCraft creates an editable document and bakes multiple maps with source provenance', { skip: process.platform === 'win32' }, async () => {
  const config = configurations[1];
  await withHost(config, async ({ host }) => {
    const id = randomUUID();
    await value(host, 'material.generate', { id, template: 'atomics', size: 32, height: 16, stripMetadata: false });
    const generated = await settle(host, config, id);
    assert.equal(generated.state, 'succeeded', JSON.stringify(generated));
    const project = await host.library.get(id);
    assert.equal(project.mime, 'application/x-craft-project');
    assert.deepEqual(project.provenance?.sourceIds, []);
    assert.deepEqual(generated.notices, []);
    assert.deepEqual(await value(host, 'material.inspect', { assetId: id, graph: 0 }), { text: '{"graph":"test"}' });
    const bake = { id: randomUUID(), assetId: id };
    await value(host, 'material.export', bake);
    const job = await settle(host, config, bake.id);
    assert.equal(job.state, 'succeeded', JSON.stringify(job));
    assert.equal(job.resultAssetIds.length, 2);
    assert.equal(job.resultAssetIds[0], bake.id);
    const names: string[] = [];
    for (const output of job.resultAssetIds) {
      const map = await host.library.get(output);
      assert.equal(map.mime, 'image/png');
      assert.deepEqual(map.provenance?.sourceIds, [id]);
      names.push(map.name);
    }
    assert.match(names[0] ?? '', /wood_baseColor\.png$/);
    assert.match(names[1] ?? '', /wood_normal\.png$/);
    assert.equal(project.name, 'MaterialCraft-material.mcraft');
    const named = randomUUID();
    await value(host, 'material.generate', { id: named, template: 'atomics', name: 'River Stone' });
    assert.equal((await settle(host, config, named)).state, 'succeeded');
    assert.equal((await host.library.get(named)).name, 'River Stone.mcraft');
    const maps = { id: randomUUID(), assetId: named };
    await value(host, 'material.export', maps);
    assert.equal((await settle(host, config, maps.id)).state, 'succeeded');
    assert.equal((await host.library.get(maps.id)).name, 'River Stone-wood_baseColor.png');
  });
});

test('VectorCraft inspects artwork and converts or exports through the Library', { skip: process.platform === 'win32' }, () =>
  withHost(configurations[0], async ({ host, assetId }) => {
    const inspect = await value(host, 'vector.inspect', { assetId, depth: 0 });
    assert.deepEqual(inspect, { text: '{"command":"document.inspect","params":{"depth":0}}' });
    for (const [tool, options] of [['vector.convert', { format: 'pdf' }], ['vector.export', { format: 'png', scale: 2 }]] as const) {
      const id = randomUUID();
      await value(host, tool, { id, assetId, ...options });
      const job = await settle(host, configurations[0], id);
      assert.equal(job.state, 'succeeded', JSON.stringify(job));
      const stored = await host.library.get(id);
      assert.equal(stored.mime, options.format === 'pdf' ? 'application/pdf' : 'image/png');
    }
  }));

test('production catalog lists notices, refuses Add when missing, and publishes no tools', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-missing-engine-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: productionModules({ root, windows: false }) });
  try {
    for (const config of configurations) {
      const listing = host.modules.catalog().map(row => moduleListing.parse(row)).find(row => row.id === config.release.id);
      assert.ok(listing?.engine);
      assert.ok(listing.engine.notices?.some(notice => notice.name === 'LICENSE-MIT'));
      const available = process.platform === 'darwin' || (process.platform === 'linux' && process.arch === 'x64');
      assert.equal(listing.engine.state, available ? 'absent' : 'unavailable_platform');
      const outcome = await call(host, 'modules.install', { id: config.release.id });
      assert.ok(!outcome.ok && outcome.code === 'unavailable');
      assert.ok(!host.registry.has(config.ns + '.run_command'));
    }
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
});
