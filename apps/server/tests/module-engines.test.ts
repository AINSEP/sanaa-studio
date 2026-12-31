import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate as tick, setTimeout as sleep } from 'node:timers/promises';
import { Refusal, engineJob, moduleListing, type CraftRelease, type EngineJob, type ModuleDefinition, type ModuleInstaller } from '@sanaa/contracts';
import { fixtureModule } from '@sanaa/fixture';
import { archiveServer, artifactFor, goodEntries, loopback, loopbackFetch, probe, type ArchiveServer } from '../../../development/test-support/engines.js';
import { zipArchive } from '../../../development/test-support/zip.js';
import { unconfined } from '../src/adapters/craft/sandbox.js';
import { createEngineInstaller } from '../src/adapters/engines/installer.js';
import { compose } from '../src/composition/index.js';
import { createModuleEngines } from '../src/module-engines.js';
import { registryDescriptors } from '../src/wiring.js';

type Host = Awaited<ReturnType<typeof compose>>;
type Setup = { platform?: string; custom?: boolean; web?: boolean; checkReady?: ModuleDefinition['checkReady']; artifact?(server: ArchiveServer, body: Buffer): CraftRelease };
type Context = { host: Host; server: ArchiveServer; root: string; body: Buffer };

/** The fixture module, declaring the probe engine served by a local test server. Nothing here reaches the internet. */
async function withEngineHost(setup: Setup, work: (context: Context) => Promise<void>) {
  const server = await archiveServer();
  const root = await mkdtemp(join(tmpdir(), 'sanaa-module-engines-'));
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  const artifact = setup.artifact?.(server, body) ?? artifactFor(server, body);
  const files = setup.web ? webFiles(server) : undefined;
  const definition: ModuleDefinition = { ...fixtureModule, checkReady: setup.checkReady, engine: { artifact, files, custom: setup.custom ?? false } };
  const engineInstaller: ModuleInstaller = createEngineInstaller({
    root, confinement: { sandbox: unconfined() }, platform: setup.platform ?? 'linux-x64', allowUrl: loopback, fetch: loopbackFetch, timeouts: { connectMs: 2000, idleMs: 5000 }, freeSpace: () => Promise.resolve(2 ** 40),
  });
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [definition], engineInstaller });
  try { await work({ host, server, root, body }); }
  finally {
    await host.close();
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
}
const page = zipArchive([{ name: 'web/' }, { name: 'web/index.html', data: '<!doctype html>' }]);
/** A files-only release, such as an editor's web build, beside the engine. */
function webFiles(server: ArchiveServer): CraftRelease {
  server.serve('/web.zip', page);
  const build = { url: server.secureUrl('/web.zip'), sha256: createHash('sha256').update(page).digest('hex'), size: page.length, unpackedSize: 100, root: 'web', executable: 'index.html' };
  return { id: 'probe-web', version: probe.version, kind: 'files', artifacts: { 'linux-x64': build } };
}
const webPage = (root: string) => join(root, 'engines', 'probe-web', probe.version, 'index.html');
const owner = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
const listing = (host: Host) => moduleListing.array().parse(host.modules.catalog())[0]!;
const engineOf = (host: Host) => listing(host).engine!;
async function startDownload(host: Host) {
  const started = await owner(host, 'modules.engine.install', { id: 'fixture' });
  assert.ok(started.ok, JSON.stringify(started));
  return engineJob.parse(started.value);
}
/** Poll the job tool until the job ends or reaches the requested phase. */
async function finished(host: Host, id: string, phase?: EngineJob['phase']): Promise<EngineJob> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const result = await owner(host, 'modules.engine.job.get', { id });
    assert.ok(result.ok);
    const job = engineJob.parse(result.value);
    if (job.state !== 'running' || job.phase === phase) return job;
    await sleep(10);
  }
  throw new Error('The engine job did not finish.');
}
const engineFile = (root: string) => join(root, 'engines', probe.id, probe.version, probe.executable);
const exists = (path: string) => stat(path).then(() => true, () => false);

test('agents can discover the engine install, progress and cancellation tools', () => withEngineHost({}, async ({ host, body, root }) => {
  const descriptors = registryDescriptors(host.registry).map(tool => tool.id);
  for (const id of ['modules.engine.install', 'modules.engine.job.get', 'modules.engine.cancel']) {
    assert.ok(descriptors.includes(id), id);
  }
  assert.equal(engineOf(host).state, 'absent');
  const context = await host.dispatcher.call({ id: 'get_page_context', input: {} }, 'agent');
  const { id, label, description } = fixtureModule.manifest;
  assert.ok(context.ok);
  assert.deepEqual((context.value as { installableModules: unknown }).installableModules,
    [{ id, name: label, description, downloadBytes: body.length, state: 'install to use' }]);
  assert.equal(await exists(engineFile(root)), false);
}));

/** The AI's own way in: the MCP command surface, which dispatches as the agent. */
async function agentCall(host: Host, toolId: string, input: unknown) {
  const meta = toolId.endsWith('.get') ? 'execute_readonly_delegated_tool' : 'execute_delegated_tool';
  const reply = await host.commands.call({ name: meta, input: { toolId, input } }, { context: { kind: 'external-agent' } });
  const [first] = reply.content as { text: string }[];
  assert.notEqual(reply.isError, true, first!.text);
  return JSON.parse(first!.text) as unknown;
}

test('the AI installs an engine and a module through its command surface', { skip: process.platform === 'win32' }, () => withEngineHost({}, async ({ host }) => {
  const job = engineJob.parse(await agentCall(host, 'modules.engine.install', { id: 'fixture' }));
  assert.equal((await finished(host, job.id)).state, 'succeeded');
  assert.equal(engineJob.parse(await agentCall(host, 'modules.engine.job.get', { id: job.id })).state, 'succeeded');
  assert.equal(engineJob.parse(await agentCall(host, 'modules.engine.cancel', { id: job.id })).state, 'succeeded');
  assert.equal(listing(host).installed, true);
  const modules = moduleListing.array().parse(await agentCall(host, 'modules.install', { id: 'fixture' }));
  assert.equal(modules[0]!.installed, true);
}));

test('one agent engine install enables the module and Remove deletes its engine', { skip: process.platform === 'win32' }, () => withEngineHost({}, async ({ host, root, body }) => {
  assert.deepEqual(engineOf(host), { state: 'absent', version: probe.version, sizeBytes: body.length, unpackedBytes: 4096 });
  assert.equal(host.registry.has('fixture.inspect'), false);
  const started = await host.dispatcher.call({ id: 'modules.engine.install', input: { id: 'fixture' } }, 'agent');
  assert.ok(started.ok);
  const job = engineJob.parse(started.value);
  assert.equal(job.state, 'running');
  assert.equal(job.moduleId, 'fixture');
  const done = await finished(host, job.id);
  assert.equal(done.state, 'succeeded');
  assert.equal(done.phase, 'done');
  assert.equal(engineOf(host).state, 'ready');
  assert.equal(listing(host).installed, true);
  assert.deepEqual(await host.dispatcher.call({ id: 'fixture.inspect', input: { selectionIds: [] } }, 'agent'), { ok: true, value: { count: 0 } });
  const again = await owner(host, 'modules.engine.install', { id: 'fixture' });
  assert.ok(!again.ok && again.code === 'conflict', 'An engine in use is not downloaded again.');
  const removed = await owner(host, 'modules.uninstall', { id: 'fixture' });
  assert.ok(removed.ok);
  assert.equal(listing(host).installed, false);
  assert.equal(host.registry.has('fixture.inspect'), false);
  assert.equal(engineOf(host).state, 'absent');
  assert.equal(await exists(engineFile(root)), false, 'Remove deletes the downloaded engine.');
}));

test('a failed activation leaves the engine ready for a one-call retry without downloading again', { skip: process.platform === 'win32' }, () => {
  let ready = false;
  return withEngineHost({ checkReady: async () => {
    if (!ready) throw new Refusal('unavailable', 'The module cannot start yet.');
  } }, async ({ host, server }) => {
    const first = await finished(host, (await startDownload(host)).id);
    assert.equal(first.state, 'failed');
    assert.equal(first.phase, 'activating');
    assert.equal(first.message, 'The module cannot start yet.');
    assert.equal(engineOf(host).state, 'ready');
    assert.equal(listing(host).installed, false);
    assert.equal(host.registry.has('fixture.inspect'), false);

    server.route('/engine.zip', (_, res) => { res.writeHead(500).end(); });
    ready = true;
    const retry = await finished(host, (await startDownload(host)).id);
    assert.equal(retry.state, 'succeeded');
    assert.equal(listing(host).installed, true);
    assert.ok(host.registry.has('fixture.inspect'));
  });
});

test('cancelling an engine job during readiness leaves the module disabled', { skip: process.platform === 'win32' }, () => withEngineHost({
  async checkReady(signal) { await sleep(30_000, undefined, { signal }); },
}, async ({ host }) => {
  const job = await startDownload(host);
  const pending = await finished(host, job.id, 'activating');
  assert.equal(pending.state, 'running');
  assert.equal(host.registry.has('fixture.inspect'), false);
  assert.ok((await owner(host, 'modules.engine.cancel', { id: job.id })).ok);
  const done = await finished(host, job.id);
  assert.equal(done.state, 'cancelled');
  assert.equal(listing(host).installed, false);
  assert.equal(engineOf(host).state, 'ready');
  assert.equal(host.registry.has('fixture.inspect'), false);
}));

test('a running download can be cancelled, and Remove waits for it', () => withEngineHost({}, async ({ host, server, root, body }) => {
  server.route('/engine.zip', (_, res) => { res.writeHead(200, { 'content-length': body.length }); res.write(body.subarray(0, 64)); });
  const job = await startDownload(host);
  const repeat = await startDownload(host);
  assert.equal(repeat.id, job.id, 'Only one download runs per module.');
  assert.equal(engineOf(host).state, 'installing');
  const busy = await owner(host, 'modules.uninstall', { id: 'fixture' });
  assert.ok(!busy.ok && busy.code === 'busy');
  const adding = await owner(host, 'modules.install', { id: 'fixture' });
  assert.ok(!adding.ok && adding.code === 'busy', 'A module is not added while its engine folder may still be replaced.');
  assert.ok((await owner(host, 'modules.engine.cancel', { id: job.id })).ok);
  const done = await finished(host, job.id);
  assert.equal(done.state, 'cancelled');
  assert.equal(done.message, 'The download was cancelled.');
  const engine = engineOf(host);
  assert.equal(engine.state, 'absent');
  assert.equal(engine.job?.state, 'cancelled', 'The listing keeps the last download so Studio can say why it stopped.');
  assert.equal(listing(host).installed, false);
  assert.equal(host.registry.has('fixture.inspect'), false);
  assert.equal(await exists(engineFile(root)), false);
}));

test('a failed download reports why, and the module can still be added without its engine', () => withEngineHost({
  artifact: (server, body) => artifactFor(server, body, { sha256: 'b'.repeat(64) }),
}, async ({ host }) => {
  const done = await finished(host, (await startDownload(host)).id);
  assert.equal(done.state, 'failed');
  assert.match(done.message ?? '', /published checksum/);
  assert.equal(done.errorId, null, 'A refusal is the owner\'s to act on, not an incident.');
  assert.ok((await owner(host, 'modules.install', { id: 'fixture' })).ok);
  assert.equal(engineOf(host).state, 'missing', 'An added module without its engine asks for it again.');
}));

test('an engine path set on this computer is used as is, and a computer without a build is told so', async () => {
  await withEngineHost({ custom: true }, async ({ host }) => {
    assert.equal(engineOf(host).state, 'custom');
    const refused = await owner(host, 'modules.engine.install', { id: 'fixture' });
    assert.ok(!refused.ok && refused.code === 'unavailable');
  });
  await withEngineHost({ custom: true, platform: 'linux-arm64' }, async ({ host }) => {
    assert.equal(engineOf(host).state, 'custom');
  });
  await withEngineHost({ platform: 'win32-x64' }, async ({ host }) => {
    assert.deepEqual(engineOf(host), { state: 'unavailable_platform', version: probe.version, reason: 'This engine is not available for this computer yet.' });
    const refused = await owner(host, 'modules.engine.install', { id: 'fixture' });
    assert.ok(!refused.ok && refused.code === 'unavailable');
  });
});

test('engine jobs and modules without an engine are not found', () => withEngineHost({}, async ({ host }) => {
  const job = await owner(host, 'modules.engine.job.get', { id: '00000000-0000-4000-8000-000000000001' });
  assert.ok(!job.ok && job.code === 'not_found');
  const unknown = await owner(host, 'modules.engine.install', { id: 'not-a-module' });
  assert.ok(!unknown.ok && unknown.code === 'not_found');
}));

/** A promise the test settles by hand. */
function deferred() {
  let settle = () => undefined as void;
  const promise = new Promise<void>(resolve => { settle = resolve; });
  return { promise, settle: () => { settle(); } };
}
const slowArtifact: CraftRelease = {
  id: probe.id, version: probe.version,
  artifacts: { 'linux-x64': { url: 'https://example.invalid/engine.zip', sha256: 'c'.repeat(64), size: 10, unpackedSize: 20, root: probe.root, executable: probe.executable } },
};
const declaration = { artifact: slowArtifact, custom: false };
const isRefusal = (code: string, message: RegExp) => (error: unknown) => error instanceof Refusal && error.code === code && message.test(error.message);
async function until(condition: () => boolean) {
  for (let attempt = 0; attempt < 1000 && !condition(); attempt++) await tick();
  assert.ok(condition());
}

/** An installer whose downloads clean up, and whose removals finish, only when the test lets them. */
function slowEngines() {
  const cleanup = deferred();
  const removal = deferred();
  const installer: ModuleInstaller = {
    supports: () => true,
    build: artifact => artifact.artifacts['linux-x64'],
    present: () => false,
    install: ({ signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => { void cleanup.promise.then(() => { reject(signal.reason as Error); }); }, { once: true });
    }),
    remove: () => removal.promise,
    sweep: () => Promise.resolve(),
  };
  return { engines: createModuleEngines({ installer, clock: Date.now, report: () => 'error-id' }), cleanup, removal };
}

test('a retry while a cancelled download is still cleaning up is refused as busy, then starts a new download', async () => {
  const { engines, cleanup } = slowEngines();
  const first = engines.start('fixture', declaration);
  await tick();
  engines.cancel(first.id);
  assert.throws(() => engines.start('fixture', declaration), isRefusal('busy', /still stopping/));
  cleanup.settle();
  await until(() => !engines.busy('fixture'));
  assert.equal(engines.get(first.id).state, 'cancelled');
  const second = engines.start('fixture', declaration);
  assert.notEqual(second.id, first.id);
  await engines.close();
  assert.equal(engines.get(second.id).state, 'cancelled');
});

test('closing refuses new downloads and waits for a removal in progress', async () => {
  const { engines, removal } = slowEngines();
  const removing = engines.remove('fixture', declaration);
  let closed = false;
  const closing = engines.close().then(() => { closed = true; });
  await sleep(20);
  assert.equal(closed, false, 'Close waits for the removal.');
  assert.throws(() => engines.start('fixture', declaration), isRefusal('unavailable', /closing/));
  removal.settle();
  await Promise.all([removing, closing]);
  assert.equal(closed, true);
});

test('a failed release removal keeps the module busy until the other release finishes', async () => {
  const pending = deferred();
  const files = { ...slowArtifact, id: 'fixture-web' };
  const error = new Error('Could not remove the engine.');
  const installer: ModuleInstaller = {
    supports: () => true,
    build: artifact => artifact.artifacts['linux-x64'],
    present: () => false,
    install: async () => {},
    remove: async artifact => {
      if (artifact === slowArtifact) throw error;
      await pending.promise;
    },
    sweep: async () => {},
  };
  const engines = createModuleEngines({ installer, clock: Date.now, report: () => 'error-id' });
  const removing = assert.rejects(engines.remove('fixture', { ...declaration, files }), error);
  try {
    await tick();
    assert.throws(() => engines.start('fixture', declaration), isRefusal('busy', /being removed/));
  } finally {
    pending.settle();
    await removing;
  }
  assert.equal(engines.busy('fixture'), false);
});

test('a module\'s web files download with its engine as one job and are removed with it', { skip: process.platform === 'win32' }, () => withEngineHost({ web: true }, async ({ host, root, body }) => {
  assert.equal(engineOf(host).sizeBytes, body.length + page.length);
  const job = await finished(host, (await startDownload(host)).id);
  assert.deepEqual([job.state, job.bytes, job.total], ['succeeded', body.length + page.length, body.length + page.length]);
  assert.deepEqual([await exists(engineFile(root)), await exists(webPage(root))], [true, true]);
  assert.equal((await stat(webPage(root))).mode & 0o111, 0, 'Web files are not executable.');
  await rm(webPage(root));
  assert.equal(engineOf(host).state, 'missing');
  assert.equal((await finished(host, (await startDownload(host)).id)).state, 'succeeded');
  assert.ok((await owner(host, 'modules.uninstall', { id: 'fixture' })).ok);
  assert.deepEqual([await exists(engineFile(root)), await exists(webPage(root))], [false, false]);
}));

test('with a custom engine only the web files download', { skip: process.platform === 'win32' }, () => withEngineHost({ web: true, custom: true }, async ({ host, root }) => {
  const job = await finished(host, (await startDownload(host)).id);
  assert.deepEqual([job.state, job.total], ['succeeded', page.length]);
  assert.deepEqual([await exists(engineFile(root)), await exists(webPage(root))], [false, true]);
}));

test('a cut download gives a reference and a fresh attempt installs cleanly', () => withEngineHost({}, async ({ host, server, root, body }) => {
  server.route('/engine.zip', (_, res) => {
    res.writeHead(200, { 'content-length': body.length });
    res.write(body.subarray(0, 100));
    setTimeout(() => { res.destroy(); }, 20);
  });
  const failure = await finished(host, (await startDownload(host)).id);
  assert.equal(failure.state, 'failed');
  assert.equal(await exists(engineFile(root)), false);
  server.serve('/engine.zip', body);
  assert.equal((await finished(host, (await startDownload(host)).id)).state, 'succeeded');
  assert.match(failure.errorId ?? '', /^ERR-/);
  assert.match(failure.message ?? '', /try again/i);
}));
