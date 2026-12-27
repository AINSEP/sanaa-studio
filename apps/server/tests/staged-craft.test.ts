import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { asset, craftFinalStates, Refusal, type CraftRelease, type ModuleDefinition } from '@sanaa/contracts';
import { documentJob } from '@sanaa/craft/document';
import { failureChars } from '@sanaa/craft/job';
import type { EngineOptions } from '../src/adapters/craft/engine.js';
import { lightcraftModule, lightcraftRelease } from '@sanaa/lightcraft';
import { pdfcraftModule, pdfcraftRelease } from '@sanaa/pdfcraft';
import { pngBytes } from '@sanaa/photocraft/testing';
import { createLightcraftEngine } from '../src/adapters/lightcraft/engine.js';
import { createPdfcraftEngine } from '../src/adapters/pdfcraft/engine.js';
import { macSandbox, type Launch, type SandboxScope } from '../src/adapters/craft/sandbox.js';
import { compose } from '../src/composition/index.js';
import { productionPdfFiles } from '../src/composition/modules.js';
import { fakeInstallPath, pdfBytes, writeCraftFake } from './fixtures/staged-craft.js';

const engines = [
  { release: lightcraftRelease, build: createLightcraftEngine, module: (options: EngineOptions) => lightcraftModule({ engine: createLightcraftEngine(options, lightcraftRelease) }), ns: 'light', name: 'Photo.png', bytes: pngBytes(12, 8), read: { width: 8, height: 12 }, command: 'photo.inspect' },
  { release: pdfcraftRelease, build: createPdfcraftEngine, module: (options: EngineOptions) => pdfcraftModule({ engine: createPdfcraftEngine(options, pdfcraftRelease) }), ns: 'pdf', name: 'Document.pdf', bytes: pdfBytes, read: { pages: 2, editable: true, encrypted: false, version: '1.7' }, command: 'file.properties' },
] as const;
type Engine = typeof engines[number];
type Host = Awaited<ReturnType<typeof compose>>;
type Wrap = { launch: Launch; scope: SandboxScope; profile: string };
type Context = { host: Host; root: string; source: string; wraps: Wrap[]; program: string };
const posixOnly = { skip: process.platform === 'win32' };

function captureSandbox(root: string, wraps: Wrap[]) {
  const sandbox = macSandbox({ launcher: '/bin/sh', hidden: [root], policy: 'staging-only', work: join(root, 'work') });
  return {
    ...sandbox,
    async wrap(launch: Launch, scope: SandboxScope) {
      const wrapped = await sandbox.wrap(launch, scope);
      wraps.push({ launch, scope, profile: wrapped.args[1] ?? '' });
      return launch;
    },
  };
}

async function withHost(root: string, modules: readonly ModuleDefinition[], work: (host: Host) => Promise<void>) {
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules });
  try { await work(host); }
  finally { await host.close(); }
}

async function inRoot(work: (root: string) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-staged-craft-')));
  try { await work(root); }
  finally { await rm(root, { recursive: true, force: true }); }
}

function withFake(entry: Engine, work: (context: Context) => Promise<void>) {
  return inRoot(async root => {
    const { id: name, version } = entry.release;
    const program = fakeInstallPath(root, name, version);
    await writeCraftFake({ program, name, version });
    const wraps: Wrap[] = [];
    const options = { root, platform: 'darwin' as const, confinement: { sandbox: captureSandbox(root, wraps) } };
    await withHost(root, [entry.module(options)], async host => {
      await value(host, 'modules.install', { id: name });
      const source = await importSource(host, entry.name, entry.bytes);
      await work({ host, root, source, program, wraps });
    });
  });
}

const owner = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');

async function value(host: Host, id: string, input: unknown) {
  const result = await owner(host, id, input);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

async function importSource(host: Host, name: string, bytes: Buffer) {
  const { uploadId } = await host.files.stage(bytes);
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null })).id;
}

async function finished(host: Host, ns: string, id: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const job = documentJob.parse(await value(host, ns + '.job.get', { id }));
    if (craftFinalStates.includes(job.state)) return job;
    await pause(20);
  }
  assert.fail('The Craft job did not finish.');
}

for (const entry of engines) {
  const { ns, release, command } = entry;
  const edit = ns + '.run_command';
  test(ns + ' refuses a missing engine without registering tools or routes', posixOnly, () => missing(entry));
  test(ns + ' checks the pinned version, fails closed on a bad override and requires its sandbox', posixOnly, () => discovery(entry));
  test(ns + ' refuses ambient input and files a staged copy for a valid agent edit', posixOnly, () =>
    withFake(entry, context => approval(context, entry)));
  test(ns + ' rejects a mismatched MCP version even when --version reports the pin', posixOnly, () =>
    withFake(entry, context => mismatchedSession(context, entry)));
  test(ns + ' registers the shared catalog tools and lets the agent cancel a running job', posixOnly, () =>
    withFake(entry, context => sharedTools(context, entry)));
  test(ns + ' preserves typed 422 and 503 failures and reports only the 503 as an incident', posixOnly, () =>
    withFake(entry, async ({ host, source }) => {
      const { params } = await value(host, ns + '.describe_command', { command }) as { params: string };
      for (const failure of [
        { status: 503, code: 'unavailable', message: 'Fake engine temporarily unavailable' },
        { status: 422, code: 'invalid_input', message: 'Fake engine refused the settings' },
      ]) {
        const id = randomUUID();
        await value(host, edit, { id, assetId: source, steps: [{ command, params: { testFailure: failure } }] });
        const job = await finished(host, ns, id);
        // A refused step (422) also says what the command takes, cut to the length a failure may have.
        const said = failure.message + (failure.status === 422 ? '\n' + command + ' takes: ' + params : '');
        const message = said.length > failureChars ? said.slice(0, failureChars - 1) + '…' : said;
        assert.deepEqual({ state: job.state, code: job.code, message: job.message }, { state: 'failed', code: failure.code, message });
        if (failure.status === 503) assert.match(job.errorId ?? '', /^ERR-/);
        else assert.equal(job.errorId, null);
      }
      assert.equal(host.routes.snapshot().installed.includes(release.id), true);
    }));
}

async function mismatchedSession({ host, source, program }: Context, { ns, release, command }: Engine) {
  await writeCraftFake({ program, name: release.id, version: release.version, protocolVersion: '1.2.3' });
  const id = randomUUID();
  await value(host, ns + '.run_command', { id, assetId: source, steps: [{ command, params: {} }] });
  const job = await finished(host, ns, id);
  assert.equal(job.code, 'unavailable');
  assert.match(job.message ?? '', /headless mode did not report version/);
  assert.deepEqual(job.resultAssetIds, []);
}

async function sharedTools({ host, source }: Context, { ns, command, release }: Engine) {
  const listing = await value(host, ns + '.list_commands', { query: command });
  assert.match(JSON.stringify(listing), new RegExp(release.version));
  const description = await value(host, ns + '.describe_command', { command });
  assert.match(JSON.stringify(description), /params/);
  const id = randomUUID();
  await value(host, ns + '.run_command', { id, assetId: source, steps: [{ command, params: { testHold: true } }] });
  const asked = await host.dispatcher.call({ id: ns + '.job.cancel', input: { id } }, 'agent');
  assert.ok(asked.ok);
  assert.deepEqual(host.approvals.list(), []);
  assert.equal((await finished(host, ns, id)).state, 'cancelled');
}

function missing(entry: Engine) {
  return inRoot(root => {
    const { release, ns } = entry;
    return withHost(root, [entry.module({ root, platform: 'darwin' })], async host => {
      const added = await owner(host, 'modules.install', { id: release.id });
      assert.ok(!added.ok && added.code === 'unavailable');
      assert.ok(!host.registry.has(ns + '.inspect'));
      assert.deepEqual(host.routes.snapshot().installed, []);
      const result = await owner(host, ns + '.job.get', {});
      assert.ok(!result.ok && result.code === 'not_found');
    });
  });
}

function discovery(entry: Engine) {
  return inRoot(async root => {
    const { release } = entry;
    const program = fakeInstallPath(root, release.id, release.version);
    const wraps: Wrap[] = [];
    const sandbox = captureSandbox(root, wraps);
    const status = (options: { override?: string; platform?: NodeJS.Platform; unavailable?: boolean } = {}) =>
      entry.build({ root, platform: options.platform ?? 'darwin', override: options.override, confinement: {
        sandbox: options.unavailable ? { ...sandbox, ready: async () => { throw new Refusal('unavailable', 'The sandbox is missing.'); } } : sandbox,
      } }, release).status(new AbortController().signal);
    await writeCraftFake({ program, name: release.id, version: '1.2.3' });
    const wrong = await status();
    assert.ok(!wrong.ready && wrong.message.includes('1.2.3'));
    await writeCraftFake({ program, name: release.id, version: release.version });
    for (const options of [{ override: release.id + '-cli' }, { override: join(root, 'missing') }, { platform: 'win32' as const }, { unavailable: true }]) {
      assert.equal((await status(options)).ready, false);
    }
    assert.equal(wraps.length, 1, 'A bad override or a missing sandbox cannot start the program');
    assert.deepEqual(await status({ override: program }), { ready: true, engine: { id: release.id + '-cli', version: release.version } });
  });
}

async function approval({ host, source, wraps, program }: Context, entry: Engine) {
  const { ns, command, release } = entry;
  const id = randomUUID();
  const edit = ns + '.run_command';
  const agent = (input: unknown) => host.dispatcher.call({ id: edit, input }, 'agent');
  const target = { id, assetId: source };
  const bad = await agent({ ...target, steps: [{ command, params: { nested: [{ name: '/private/tmp/secret' }] } }] });
  assert.ok(!bad.ok && bad.code === 'invalid_input');
  assert.deepEqual(host.approvals.list(), []);
  const steps = [{ command, params: {} }];
  assert.deepEqual(wraps.map(({ launch }) => launch.args), [['--version']]);
  const started = await agent({ ...target, steps });
  assert.ok(started.ok, JSON.stringify(started));
  assert.deepEqual(host.approvals.list(), []);
  assert.deepEqual((await finished(host, ns, id)).resultAssetIds, [id]);
  const derived = asset.parse(await value(host, 'asset.get', { id }));
  assert.deepEqual(derived.provenance, { sourceIds: [source], operation: edit, params: {
    request: ns === 'light' ? { steps, format: 'png' } : { steps }, steps, format: ns === 'light' ? 'png' : 'pdf',
    engine: { id: release.id + '-cli', version: release.version },
  } });
  const original = asset.parse(await value(host, 'asset.get', { id: source }));
  const originalFile = await host.library.locate(original);
  assert.equal(original.provenance, null);
  const stats = await value(host, ns + '.inspect', { assetId: source });
  assert.deepEqual(stats, { assetId: source, mime: original.mime, ...entry.read });
  assert.deepEqual(await readFile(originalFile.path), entry.bytes);
  checkScopes(wraps, program, release);
}

function checkScopes(wraps: Wrap[], program: string, release: CraftRelease) {
  const [version, ...jobs] = wraps;
  assert.ok(version);
  assert.deepEqual(version.launch.args, ['--version']);
  assert.deepEqual(version.scope, { readable: [], writable: [] });
  assert.ok(version.profile.includes('(subpath "' + dirname(program) + '")'));
  assert.equal(jobs.length, 2, release.id + ' edit and inspect should each launch once');
  for (const [index, { scope, profile }] of jobs.entries()) {
    const { staging } = scope;
    assert.ok(staging && staging.includes('/work/modules/' + release.id + '/job-'));
    assert.deepEqual(scope.readable, [staging]);
    assert.deepEqual(scope.writable, index === 0 ? [join(staging, 'out'), join(staging, 'home')] : [join(staging, 'home')]);
    assert.ok(profile.includes('(deny network*)') && profile.includes('(deny file-read*)'));
    assert.ok(profile.includes('(subpath "' + dirname(program) + '")'));
    assert.ok(profile.includes('(subpath "' + staging + '")'));
    assert.ok(!profile.split('\n').find(line => line.startsWith('(allow file-write*'))?.includes(join(staging, 'in')));
  }
}

test('PdfCraft files each split or rendered page and records all merge inputs', posixOnly, () =>
  withFake(engines[1], async ({ host, source }) => {
    const second = await importSource(host, 'Second.pdf', pdfBytes);
    const edits = [
      { action: 'merge', input: { sources: [{ assetId: source, pages: '1 - 2' }, { assetId: second }] }, count: 1, mime: 'application/pdf', sources: [source, second] },
      { action: 'split', input: { assetId: source, every: 1 }, count: 2, mime: 'application/pdf', sources: [source] },
      { action: 'export', input: { assetId: source, format: 'png' }, count: 2, mime: 'image/png', sources: [source] },
    ];
    for (const edit of edits) {
      const id = randomUUID();
      await value(host, 'pdf.' + edit.action, { id, ...edit.input, stripMetadata: false });
      const job = await finished(host, 'pdf', id);
      assert.equal(job.state, 'succeeded', job.message ?? '');
      assert.deepEqual(job.notices, []);
      assert.equal(job.resultAssetIds.length, edit.count);
      for (const [index, output] of job.resultAssetIds.entries()) {
        const result = asset.parse(await value(host, 'asset.get', { id: output }));
        assert.equal(result.mime, edit.mime);
        assert.deepEqual(result.provenance?.sourceIds, edit.sources);
        if (edit.action === 'split') await assertPageOrder(host, result, index);
      }
    }
  }));

async function assertPageOrder(host: Host, result: ReturnType<typeof asset.parse>, index: number) {
  const { path } = await host.library.locate(result);
  assert.ok((await readFile(path, 'utf8')).endsWith(index === 0 ? '%page 2' : '%page 10'));
}

test('LightCraft applies typed adjustments and exports a fresh image', posixOnly, () =>
  withFake(engines[0], async ({ host, source }) => {
    const edits = [
      { action: 'apply', input: { values: { 'light.exposure': 0.5 } } },
      { action: 'export', input: { format: 'png', longEdge: 12 } },
    ];
    for (const { action, input } of edits) {
      const id = randomUUID();
      await value(host, 'light.' + action, { id, assetId: source, ...input });
      assert.deepEqual((await finished(host, 'light', id)).resultAssetIds, [id]);
      const result = asset.parse(await value(host, 'asset.get', { id }));
      assert.equal(result.mime, 'image/png');
      assert.equal(result.provenance?.operation, 'light.' + action);
    }
  }));

test('PdfCraft gives explicit refusals for TIFF, OCR and compression without a smaller result', posixOnly, () =>
  withFake(engines[1], async ({ host, source, wraps }) => {
    const input = { id: randomUUID(), assetId: source };
    const tiff = await owner(host, 'pdf.export', { ...input, format: 'tiff' });
    const ocr = await owner(host, 'pdf.ocr', input);
    assert.ok(!tiff.ok && tiff.code === 'invalid_input' && tiff.message.includes('TIFF'));
    assert.ok(!ocr.ok && ocr.code === 'unavailable' && ocr.message.includes('Vision'));
    assert.deepEqual(wraps.map(({ launch }) => launch.args), [['--version']]);
    await value(host, 'pdf.compress', input);
    const job = await finished(host, 'pdf', input.id);
    assert.equal(job.code, 'invalid_input');
    assert.match(job.message ?? '', /could not make this PDF smaller/);
    assert.deepEqual(job.resultAssetIds, []);
  }));

test('PdfCraft makes a PDF from Library pictures, at their own size or fitted to a chosen page', posixOnly, () =>
  withFake(engines[1], async ({ host, source }) => {
    const tall = await importSource(host, 'Poster.png', pngBytes(12, 17));
    const wide = await importSource(host, 'Banner.png', pngBytes(20, 5));
    const made = async (name: string, input: object) => {
      const id = randomUUID();
      await value(host, 'pdf.from_images', { id, assetIds: [tall, wide], ...input });
      const job = await finished(host, 'pdf', id);
      assert.equal(job.state, 'succeeded', job.message ?? '');
      const result = asset.parse(await value(host, 'asset.get', { id }));
      assert.equal(result.name, name);
      assert.deepEqual(result.provenance?.sourceIds, [tall, wide]);
      return (await readFile(host.library.locate(result).path, 'utf8')).slice(pdfBytes.length);
    };
    assert.deepEqual(JSON.parse(await made('Poster-pages.pdf', {})), { doc: 21, placed: [] });
    // 875×1240 and 2000×500 pictures on 420×595 pages: centred, proportions kept, as corner rectangles.
    const { placed: [page, first, second] } = JSON.parse(await made('Poster-pages-2.pdf', { width: 420, height: 595 }));
    assert.deepEqual(page, { width: 420, height: 595, pages: 2 });
    for (const [rect, ratio] of [[first, 875 / 1240], [second, 4]] as const) {
      const [left, top, right, bottom] = rect as [number, number, number, number];
      assert.ok(Math.abs((right - left) / (bottom - top) - ratio) < 0.001);
      assert.ok(Math.abs(left + right - 420) < 0.001 && Math.abs(top + bottom - 595) < 0.001);
    }
    for (const input of [{ assetIds: [source] }, { assetIds: [tall], width: 420 }, { assetIds: [tall], pageSize: 'a4', width: 1, height: 1 }]) {
      const refused = await owner(host, 'pdf.from_images', { id: randomUUID(), ...input });
      assert.ok(!refused.ok && refused.code === 'invalid_input', JSON.stringify(refused));
    }
  }));

test('pdf.look draws one page of a Library PDF without the editor and saves nothing', posixOnly, () =>
  withFake(engines[1], async ({ host, source, wraps }) => {
    const seen = await value(host, 'pdf.look', { assetId: source, page: 2, maxSize: 512 });
    assert.deepEqual(seen, { content: [{ type: 'image', mimeType: 'image/png', data: pngBytes(12, 8).toString('base64') }] });
    const render = wraps.at(-1);
    assert.ok(render?.scope.staging);
    assert.deepEqual(render.scope.writable, [join(render.scope.staging, 'home')]);
    assert.deepEqual(render.launch.args.slice(0, 1), ['render']);
    // The longer side of the second fake page is 2000 points.
    assert.equal(render.launch.args[render.launch.args.indexOf('--dpi') + 1], String(511.5 * 72 / 2000));
    const beyond = await owner(host, 'pdf.look', { assetId: source, page: 3 });
    assert.ok(!beyond.ok && beyond.code === 'invalid_input' && /2 pages/.test(beyond.message), JSON.stringify(beyond));
  }));

test('the PdfCraft Library probe launches on a disposable copy with only its temporary home writable', posixOnly, () => inRoot(async root => {
  const { release } = engines[1];
  const program = fakeInstallPath(root, release.id, release.version);
  await writeCraftFake({ name: release.id, version: release.version, program });
  const wraps: Wrap[] = [];
  const { launch } = createPdfcraftEngine({ root, platform: 'darwin', confinement: { sandbox: captureSandbox(root, wraps) } }, release);
  const files = productionPdfFiles({ root, windows: false }, launch);
  await withHost(root, [], async host => {
    const source = await importSource(host, 'Original.pdf', pdfBytes);
    const original = asset.parse(await value(host, 'asset.get', { id: source }));
    const { path } = await host.library.locate(original);
    assert.deepEqual(await files.probe(path), { pages: 2 });
    const [version, probe] = wraps;
    assert.deepEqual(version?.launch.args, ['--version']);
    assert.ok(probe);
    const [staged] = probe.scope.readable;
    assert.ok(staged && staged.startsWith(join(root, 'work', 'pdf-probes')));
    assert.deepEqual(probe.scope.writable, [join(staged, 'home')]);
    assert.deepEqual(probe.launch.args, ['info', join(staged, 'in', 'source.pdf')]);
    await assert.rejects(readFile(join(staged, 'in', 'source.pdf')), { code: 'ENOENT' });
    assert.deepEqual(await readFile(path), pdfBytes);
  });
}));
