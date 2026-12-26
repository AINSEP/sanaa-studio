import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { asset, craftFinalStates, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { documentJob } from '@sanaa/craft/document';
import { designcraftModule, designcraftRelease } from '@sanaa/designcraft';
import { figcraftModule, figcraftRelease } from '@sanaa/figcraft';
import { zipArchive } from '../../../development/test-support/zip.js';
import { createDesigncraftEngine } from '../src/adapters/designcraft/engine.js';
import { createFigcraftEngine } from '../src/adapters/figcraft/engine.js';
import type { EngineOptions } from '../src/adapters/craft/engine.js';
import { macSandbox, type Launch, type SandboxScope } from '../src/adapters/craft/sandbox.js';
import { compose } from '../src/composition/index.js';
import { productionModules } from '../src/composition/modules.js';

const cli = new URL('./fixtures/craft-document.mjs', import.meta.url);
type Host = Awaited<ReturnType<typeof compose>>;
type Captured = { launch: Launch; scope: SandboxScope; profile: string };
type Case = {
  name: string; ns: string; step: string; conversion: string; release: CraftRelease;
  make(options: EngineOptions): { module: ModuleDefinition; status: ReturnType<typeof createFigcraftEngine>['status'] };
};

const cases: readonly [Case, Case] = [
  {
    name: 'figcraft', ns: 'fig', step: 'node.create', conversion: 'fig', release: figcraftRelease,
    make(options) {
      const engine = createFigcraftEngine(options, figcraftRelease);
      return { module: figcraftModule({ engine }), status: engine.status };
    },
  },
  {
    name: 'designcraft', ns: 'design', step: 'frame.create', conversion: 'idml', release: designcraftRelease,
    make(options) {
      const engine = createDesigncraftEngine(options, designcraftRelease);
      return { module: designcraftModule({ engine }), status: engine.status };
    },
  },
];

const posix = { skip: process.platform === 'win32' };

for (const craft of cases) {
  test(craft.name + ' runs agent edits and rejects unsafe input before launching', posix, () => withEngineHost(craft, approvals));
  test(craft.name + ' stages, inspects, exports and converts through the scoped launcher', posix, () => withEngineHost(craft, operations));
  test(craft.name + ' keeps 422 and 503 codes and messages in jobs and inspections', posix, () => withEngineHost(craft, failures));
  test(craft.name + ' refuses missing programs, wrong overrides and a missing sandbox', posix, () => readiness(craft));
  test(craft.name + ' verifies the exact version even for a custom executable', posix, () => pinnedVersion(craft));
  test(craft.name + ' refuses a changed Library file before launching', posix, () => withEngineHost(craft, changedSource));
  test(craft.name + ' refuses a hard-linked result', posix, () => withEngineHost(craft, linkedResult));
  test(craft.name + ' cancels a pending export without publishing', posix, () => withEngineHost(craft, cancelExport));
  test(craft.name + ' surfaces plain inspection refusals', posix, () => withEngineHost(craft, plainRefusal));
}

test('designcraft starts a new layout with file.new and saves it with no source file', posix, () => {
  const designcraft = cases.find(entry => entry.name === 'designcraft');
  assert.ok(designcraft);
  return withEngineHost(designcraft, newLayout);
});

async function newLayout(fixture: Fixture) {
  const { host, craft } = fixture;
  const id = randomUUID();
  const steps = [{ command: craft.step, params: {} }];
  await value(host, 'design.create', { id, name: 'Flyer', preset: 'A4', steps });
  const job = await finished(fixture, id);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.equal(job.assetId, null);
  assert.deepEqual(job.engineOutput?.map(row => row.command), [craft.step]);
  const made = asset.parse(await value(host, 'asset.get', { id }));
  assert.equal(made.name, 'Flyer.designcraft');
  assert.equal(made.provenance?.operation, 'design.create');
  assert.deepEqual(made.provenance?.sourceIds, []);
}

test('production pins both releases for macOS and Linux x64', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-document-modules-'));
  try {
    const modules = productionModules({ root, windows: false });
    for (const craft of cases) {
      const definition = modules.find(entry => entry.manifest.id === craft.name);
      assert.equal(definition?.engine?.artifact, craft.release);
      assert.ok(craft.release.notices?.some(notice => notice.name === 'LICENSE-MIT'));
      assert.ok(craft.release.notices?.some(notice => notice.name.startsWith('OFL-')));
      assert.ok(craft.release.artifacts['darwin-arm64']?.size);
      assert.equal(craft.release.artifacts['linux-x64']?.executable, 'bin/' + craft.release.id + '-cli');
      assert.equal(craft.release.artifacts['win32-x64'], undefined);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

type Fixture = { host: Host; craft: Case; root: string; launches: Captured[] };

async function withEngineHost(craft: Case, work: (fixture: Fixture) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-document-craft-'));
  const launches: Captured[] = [];
  try {
    await installFake(root, craft);
    const sandbox = recordingSandbox(root, launches);
    const { module } = craft.make({ root, platform: 'darwin', confinement: { sandbox } });
    const host = await startHost(root, [module]);
    try {
      await value(host, 'modules.install', { id: craft.name });
      assert.ok(host.routes.snapshot().installed.includes(craft.name));
      await work({ host, craft, root, launches });
    } finally { await host.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
}

function recordingSandbox(root: string, launches: Captured[], programFileOnly = false) {
  const sandbox = macSandbox({ policy: 'staging-only', programFileOnly, hidden: [root], work: join(root, 'work'), launcher: '/bin/sh' });
  return {
    ...sandbox,
    async wrap(launch: Launch, scope: SandboxScope) {
      const scoped = await sandbox.wrap(launch, scope);
      launches.push({ launch, scope, profile: scoped.args[1] ?? '' });
      // Execute only the synthetic probe on Linux. The recorded profile is the production profile.
      return launch;
    },
  };
}

async function installFake(root: string, craft: Case) {
  const directory = join(root, 'engines', craft.name, craft.release.version);
  await mkdir(directory, { recursive: true });
  await copyFile(cli, join(directory, 'fake.mjs'));
  const path = join(directory, craft.name + '-cli');
  const script = '#!/bin/sh\nexec "' + process.execPath + '" "' + join(directory, 'fake.mjs') + '" ' + craft.name + ' ' + craft.release.version + ' "$@"\n';
  await writeFile(path, script, { mode: 0o700 });
  await writeFile(join(directory, 'sample.' + craft.name), sourceBytes(craft, 'edited'));
  await writeFile(join(directory, 'sample.pdf'), '%PDF-1.7\n');
  await writeFile(join(directory, 'sample.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=', 'base64'));
  const converted = craft.conversion === 'fig' ? zipArchive([{ name: 'canvas.fig', data: 'fig-kiwi' }])
    : zipArchive([{ name: 'mimetype', data: 'application/vnd.adobe.indesign-idml-package' }, { name: 'designmap.xml', data: '<Document/>' }]);
  await writeFile(join(directory, 'sample.' + craft.conversion), converted);
  await writeFile(join(directory, 'sample.json'), '{"document":"a plain JSON result"}');
  await writeFile(join(directory, 'sample.xml'), '<vector xmlns:android="http://schemas.android.com/apk/res/android"/>');
  return path;
}

function sourceBytes(craft: Case, marker: string) {
  const entry = craft.ns === 'fig' ? { name: 'document.json', data: JSON.stringify({ format: 'figcraft', version: 1, name: marker }) }
    : { name: 'mimetype', data: 'application/vnd.designcraft+zip' };
  return zipArchive([entry, { name: 'test.txt', data: marker }]);
}

function startHost(root: string, modules: readonly ModuleDefinition[]) {
  return compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules });
}

function addSource({ host, craft }: Fixture, marker = 'source') {
  return importSource(host, 'Example.' + craft.name, sourceBytes(craft, marker));
}

async function importSource(host: Host, name: string, bytes: Buffer) {
  const { uploadId } = await host.files.stage(bytes, { name });
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null }));
}

const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');

async function value(host: Host, id: string, input: unknown) {
  const result = await call(host, id, input);
  assert.ok(result.ok, id + ' ' + JSON.stringify(result));
  return result.value;
}

async function finished({ host, craft }: Fixture, id: string) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const job = documentJob.parse(await value(host, craft.ns + '.job.get', { id }));
    if (craftFinalStates.includes(job.state)) return job;
    await wait(10);
  }
  throw new Error('The document job did not finish.');
}

async function approvals(fixture: Fixture) {
  const { host, craft, launches } = fixture;
  const before = launches.length;
  const original = await addSource(fixture);
  const id = craft.ns + '.run_command';
  const target = { id: randomUUID(), assetId: original.id };
  const ask = (params: Record<string, string>) => host.dispatcher.call({
    id, input: { ...target, steps: [{ command: craft.step, params }] },
  }, 'agent');
  const refused = await ask({ name: '/outside/secret' });
  assert.ok(!refused.ok && refused.code === 'invalid_input');
  assert.deepEqual(host.approvals.list(), []);
  assert.equal(launches.length, before);

  const steps = [{ command: craft.step, params: { text: 'Read https://example.org' } }];
  const started = await ask(steps[0]?.params ?? {});
  assert.ok(started.ok);
  assert.deepEqual(host.approvals.list(), []);
  const job = await finished(fixture, target.id);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.deepEqual(job.engineOutput?.map(row => row.command), [craft.step]);
  const created = asset.parse(await value(host, 'asset.get', { id: target.id }));
  assert.deepEqual(created.provenance, {
    sourceIds: [original.id], operation: id, params: { request: {}, format: craft.name, steps,
      engine: { id: craft.name + '-cli', version: craft.release.version } },
  });
  assert.equal(created.name, 'Example-edited.' + craft.name);
  assert.equal(created.mime, 'application/x-craft-project');
  assert.notEqual(created.blob, original.blob);
  assert.deepEqual(await readFile(host.library.locate(original).path), sourceBytes(craft, 'source'));
}

async function operations(fixture: Fixture) {
  const { host, craft, root, launches } = fixture;
  const source = await addSource(fixture);
  const inspected = await value(host, craft.ns + '.inspect', { assetId: source.id });
  assert.match(JSON.stringify(inspected), /<job>/);
  assert.doesNotMatch(JSON.stringify(inspected), new RegExp(root));
  const catalog = await value(host, craft.ns + '.describe_command', { command: craft.step });
  assert.match(JSON.stringify(catalog), new RegExp(craft.step));
  await resultFor(fixture, { id: randomUUID(), assetId: source.id, format: 'pdf' }, 'export');
  const target = { id: randomUUID(), assetId: source.id, format: craft.conversion, ...(craft.ns === 'fig' ? { strict: true } : {}) };
  await resultFor(fixture, target, 'convert');
  const [version, inspection, ...jobs] = launches;
  assert.ok(version);
  assert.deepEqual(version.launch.args, ['--version']);
  assert.deepEqual(version.scope.writable, []);
  assert.deepEqual(version.scope.readable, []);
  assert.ok(version.profile.includes(dirname(version.launch.command)));
  assert.ok(inspection);
  assertScope(inspection, craft.name, true);
  assert.equal(jobs.length, 2);
  for (const job of jobs) assertScope(job, craft.name);
  assert.deepEqual(await readdir(join(root, 'work', 'modules', craft.name)), []);
}

function assertScope(job: Captured, name: string, readOnly = false) {
  const [stage] = job.scope.readable;
  assert.ok(stage);
  assert.ok(stage.includes('/modules/' + name + '/job-'));
  assert.deepEqual(job.scope.writable, readOnly ? [join(stage, 'home')] : [join(stage, 'out'), join(stage, 'home')]);
  assert.match(job.profile, /\(deny network\*\)/u);
  assert.match(job.profile, /\(deny file-read\*\)/u);
  assert.match(job.profile, /\(deny file-write\*\)/u);
  const writeRule = job.profile.split('\n').find(line => line.startsWith('(allow file-write*'));
  assert.ok(writeRule);
  assert.equal(writeRule.includes(join(stage, 'out')), !readOnly);
  assert.ok(!writeRule.includes(join(stage, 'in')));
  assert.ok(!writeRule.includes(dirname(job.launch.command)));
  assert.ok(job.profile.includes(dirname(job.launch.command)));
}

async function resultFor(fixture: Fixture, target: { id: string; assetId: string; format: string }, tool: string) {
  const { host, craft } = fixture;
  await value(host, craft.ns + '.' + tool, target);
  const job = await finished(fixture, target.id);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  const item = asset.parse(await value(host, 'asset.get', { id: target.id }));
  assert.ok(item.name.endsWith('.' + target.format));
  if (target.format === 'idml') assert.deepEqual(job.notices, [
    'Sanaa could not remove metadata from this project file. It was saved with its metadata.',
    'IDML discarded editorial notes: 2.', 'IDML converted endnotes to plain text: 1.',
  ]);
  assert.deepEqual(item.provenance?.sourceIds, [target.assetId]);
}

async function failures(fixture: Fixture) {
  const { host, craft } = fixture;
  for (const status of [422, 503]) {
    const source = await addSource(fixture, 'fail' + status);
    const input = { id: randomUUID(), assetId: source.id, format: 'pdf' };
    const failure = await call(host, craft.ns + '.inspect', { assetId: source.id });
    assert.ok(!failure.ok);
    const expected = status === 503 ? 'unavailable' : 'invalid_input';
    assert.equal(failure.code, expected);
    assert.equal(failure.message, 'The fake engine refused the document.');
    assert.equal(Boolean(failure.errorId), status === 503);
    await value(host, craft.ns + '.export', input);
    const job = await finished(fixture, input.id);
    assert.equal(job.state, 'failed');
    assert.equal(job.message, failure.message);
    assert.equal(job.code, expected);
    assert.equal(Boolean(job.errorId), status === 503);
    assert.deepEqual(job.resultAssetIds, []);
  }
}

async function readiness(craft: Case) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-doc-readiness-'));
  try {
    const launches: Captured[] = [];
    const sandbox = recordingSandbox(root, launches);
    const options = { root, platform: 'darwin' as const, confinement: { sandbox } };
    const missing = craft.make(options);
    const host = await startHost(root, [missing.module]);
    try {
      const response = await call(host, 'modules.install', { id: craft.name });
      assert.ok(!response.ok && response.code === 'unavailable');
      assert.ok(!host.registry.has(craft.ns + '.inspect'));
      assert.deepEqual(host.routes.snapshot().installed, []);
    } finally { await host.close(); }
    const path = await installFake(root, craft);
    for (const override of [join(root, 'missing'), 'relative-engine']) {
      const engine = craft.make({ ...options, override });
      const status = await engine.status(AbortSignal.timeout(5000));
      assert.ok(!status.ready && /SANAA_/.test(status.message));
    }
    const noSandbox = macSandbox({ hidden: [root], launcher: join(root, 'missing-sandbox') });
    const engine = craft.make({ ...options, override: path, confinement: { sandbox: noSandbox } });
    const status = await engine.status(AbortSignal.timeout(5000));
    assert.ok(!status.ready && /macOS sandbox/.test(status.message));
    assert.equal(launches.length, 0);
  } finally { await rm(root, { recursive: true, force: true }); }
}


async function pinnedVersion(craft: Case) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-doc-version-'));
  try {
    const defaultPath = await installFake(root, craft);
    const override = join(dirname(defaultPath), 'wrong-version');
    const script = await readFile(defaultPath, 'utf8');
    await writeFile(override, script.replace(' ' + craft.release.version + ' ', ' 0.0.0 '), { mode: 0o700 });
    const launches: Captured[] = [];
    const sandbox = recordingSandbox(root, launches, true);
    const engine = craft.make({ root, override, platform: 'darwin', confinement: { sandbox } });
    const status = await engine.status(AbortSignal.timeout(5000));
    assert.ok(!status.ready && status.message.includes('0.0.0'));
    const [version, ...other] = launches;
    assert.ok(version);
    assert.equal(version.launch.command, await realpath(override));
    assert.deepEqual(version.scope, { readable: [], writable: [] });
    const readRule = version.profile.split('\n').find(line => line.startsWith('(allow file-read*') && line.includes(version.launch.command));
    assert.ok(readRule);
      assert.ok(!readRule.includes('(subpath "' + dirname(version.launch.command) + '")'));
    assert.deepEqual(other, []);
  } finally { await rm(root, { recursive: true, force: true }); }
}

async function changedSource({ host, craft, root, launches }: Fixture) {
  const sample = await readFile(join(root, 'engines', craft.name, craft.release.version, 'sample.' + craft.conversion));
  const source = await importSource(host, 'Example.' + craft.conversion, sample);
  const before = launches.length;
  const changed = Buffer.alloc(source.bytes);
  changed.write('%PDF-1.7\n');
  await writeFile(host.library.locate(source).path, changed);
  const result = await call(host, craft.ns + '.inspect', { assetId: source.id });
  assert.ok(!result.ok && result.code === 'invalid_input');
  assert.match(result.message, /recorded Library type/);
  assert.equal(launches.length, before);
}

async function linkedResult(fixture: Fixture) {
  const { craft, host } = fixture;
  const source = await addSource(fixture, 'hardlink');
  const id = randomUUID();
  await value(host, craft.ns + '.export', { id, assetId: source.id, format: 'pdf' });
  const job = await finished(fixture, id);
  assert.equal(job.state, 'failed');
  assert.equal(job.code, 'incident');
  assert.deepEqual(job.resultAssetIds, []);
}

async function cancelExport(fixture: Fixture) {
  const { craft, host } = fixture;
  const source = await addSource(fixture, 'hold export');
  const id = randomUUID();
  await value(host, craft.ns + '.export', { id, assetId: source.id, format: 'pdf' });
  const pending = documentJob.parse(await value(host, craft.ns + '.job.get', { id }));
  assert.ok(!craftFinalStates.includes(pending.state));
  await value(host, craft.ns + '.job.cancel', { id });
  const job = await finished(fixture, id);
  assert.equal(job.state, 'cancelled');
  assert.deepEqual(job.resultAssetIds, []);
}

async function plainRefusal(fixture: Fixture) {
  const { craft, host } = fixture;
  const source = await addSource(fixture, 'plain refusal');
  const response = await call(host, craft.ns + '.inspect', { assetId: source.id });
  assert.deepEqual(response, { ok: false, code: 'invalid_input', message: 'Choose a page to inspect.' });
}

test('FigCraft files a syntax-checked JSON conversion and a Vector Drawable export', posix, () => withEngineHost(cases[0], async fixture => {
  const source = await addSource(fixture);
  const { host } = fixture;
  const jsonId = randomUUID();
  await value(host, 'fig.convert', { id: jsonId, assetId: source.id, format: 'json', stripMetadata: true });
  const job = await finished(fixture, jsonId);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  assert.ok(job.notices.some(notice => notice.includes('metadata')));
  const result = asset.parse(await value(host, 'asset.get', { id: jsonId }));
  assert.equal(result.mime, 'application/json');
  await resultFor(fixture, { id: randomUUID(), assetId: source.id, format: 'xml' }, 'export');
}));

test('DesignCraft files each file of a batch export as its own Library item', posix, () => withEngineHost(cases[1], async fixture => {
  const source = await addSource(fixture);
  const { host, root } = fixture;
  const id = randomUUID();
  const batch = { command: 'file.exportBatch', params: { job: { versions: [{ name: 'Proof', format: 'pdf' }] } } };
  const steps = [batch, { command: 'file.exportBatch', params: { dryRun: true } }, batch];
  await value(host, 'design.run_command', { id, assetId: source.id, steps });
  const job = await finished(fixture, id);
  assert.equal(job.state, 'succeeded', JSON.stringify(job));
  const created = await Promise.all(job.resultAssetIds.map(async result => asset.parse(await value(host, 'asset.get', { id: result }))));
  // Both batches are saved; the Library numbers a name it already uses.
  assert.deepEqual(created.map(({ name, mime }) => [name, mime]), [['Example-edited.designcraft', 'application/x-craft-project'],
    ['Cover.png', 'image/png'], ['Proof - Cover.pdf', 'application/pdf'], ['Proof - Cover-2.pdf', 'application/pdf'],
    ['Cover-2.png', 'image/png'], ['Proof - Cover-3.pdf', 'application/pdf'], ['Proof - Cover-4.pdf', 'application/pdf']]);
  assert.match(JSON.stringify(job.engineOutput), /<job>/);
  assert.doesNotMatch(JSON.stringify(job.engineOutput), new RegExp(root));
}));
