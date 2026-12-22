import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { z } from 'zod';
import { asset, craftFinalStates, craftJob, pptxMime } from '@sanaa/contracts';
import { deckcraftEditor, deckcraftModule, deckcraftRelease } from '@sanaa/deckcraft';
import { effectcraftEditor, effectcraftModule, effectcraftRelease } from '@sanaa/effectcraft';
import { pngBytes } from '@sanaa/photocraft/testing';
import { createDeckcraftEngine } from '../src/adapters/deckcraft/engine.js';
import { createEffectcraftEngine } from '../src/adapters/effectcraft/engine.js';
import { createEngineInstaller } from '../src/adapters/engines/installer.js';
import { macSandbox, type SandboxScope } from '../src/adapters/craft/sandbox.js';
import { compose } from '../src/composition/index.js';
import { genericZip, nativeDeck, powerPoint } from './fixtures/craft-presentations.js';

const fakeScript = fileURLToPath(new URL('./fixtures/craft-engines.mjs', import.meta.url));
const video = Buffer.from('000000186674797069736f6d4f726967696e616c', 'hex');
const cases = [
  { slug: 'effectcraft', ns: 'effect', release: effectcraftRelease, build: createEffectcraftEngine,
    source: { name: 'Video.mp4', bytes: video }, edit: 'effect.apply', input: { effect: 'Gaussian Blur' }, web: effectcraftEditor.files },
  { slug: 'deckcraft', ns: 'deck', release: deckcraftRelease, build: createDeckcraftEngine,
    source: { name: 'Slides.pptx', bytes: powerPoint }, edit: 'deck.add_slide', input: { title: 'Next steps' }, web: deckcraftEditor.files },
] as const;
type Case = typeof cases[number];
type Host = Awaited<ReturnType<typeof compose>>;
type Launch = { command: string; profile: string; scope: SandboxScope; args: readonly string[] };

const posix = { skip: process.platform === 'win32' };
const shellQuote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'";
const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
const ask = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'agent');
const composeAt = (root: string, modules?: Parameters<typeof compose>[0]['modules']) =>
  compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules });

async function executable(path: string, script: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, '#!/bin/sh\n' + script + '\n');
  await chmod(path, 0o755);
}

async function setup(root: string, entry: Case) {
  const program = join(root, 'engines', entry.slug, entry.release.version, entry.slug + '-cli');
  const log = join(root, 'fake.log');
  const config = join(root, 'fake.json');
  const launcher = join(root, 'sandbox-launcher');
  await writeFile(config, JSON.stringify({ engine: entry.slug, version: entry.release.version, log }));
  await executable(program, 'exec ' + [process.execPath, fakeScript, config].map(shellQuote).join(' ') + ' "$@"');
  await executable(launcher, 'test "$1" = -p || exit 65\nshift 2\nexec "$@"');
  const sandbox = macSandbox({ hidden: [root], launcher, label: entry.slug, policy: entry.release.sandbox, work: join(root, 'work') });
  const launches: Launch[] = [];
  return { program, config, log, launcher, launches, options: {
    root, platform: 'darwin' as const, release: entry.release, confinement: { sandbox: {
      ...sandbox,
      async wrap(launch: Parameters<typeof sandbox.wrap>[0], scope: SandboxScope) {
        const wrapped = await sandbox.wrap(launch, scope);
        launches.push({ command: launch.command, profile: wrapped.args[1] ?? '', scope, args: launch.args });
        return wrapped;
      },
    } },
  } };
}

async function withCraft(entry: Case, run: (host: Host, context: Awaited<ReturnType<typeof setup>> & { root: string }) => Promise<void>) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-' + entry.slug + '-')));
  try {
    const context = await setup(root, entry);
    const definition = moduleFor(entry, context.options);
    const host = await composeAt(root, [definition]);
    try {
      await value(host, 'modules.install', { id: entry.slug });
      await run(host, { ...context, root });
    } finally { await host.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
}

function moduleFor(entry: Case, options: Parameters<Case['build']>[0]) {
  if (entry.slug === 'effectcraft') return effectcraftModule(createEffectcraftEngine(options), options.override !== undefined);
  return deckcraftModule(createDeckcraftEngine(options), options.override !== undefined);
}

async function value(host: Host, tool: string, input: unknown) {
  const result = await call(host, tool, input);
  assert.ok(result.ok, tool + ': ' + JSON.stringify(result));
  return result.value;
}

async function importAsset(host: Host, { name, bytes }: Case['source'] | { name: string; bytes: Buffer }) {
  const { uploadId } = await host.files.stage(bytes, { name });
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null }));
}

async function settle(host: Host, entry: Case, id: string) {
  for (let attempt = 0; attempt < 250; attempt++) {
    const job = craftJob.loose().parse(await value(host, entry.ns + '.job.get', { id }));
    if (craftFinalStates.includes(job.state)) return job;
    await wait(10);
  }
  throw new Error('The fake Craft job did not finish.');
}

for (const entry of cases) {
  test(entry.slug + ' runs an agent edit and files a staged copy under the strict sandbox profile', posix, () => withCraft(entry, async (host, context) => {
    const source = await importAsset(host, entry.source);
    const input = { id: randomUUID(), assetId: source.id, ...entry.input, stripMetadata: false };
    assert.ok(host.routes.table().routes.some(route => route.path === '/modules/' + entry.slug + '/overview'));
    assert.deepEqual(context.launches.map(launch => launch.args), [['--version']]);
    const started = await ask(host, entry.edit, input);
    assert.ok(started.ok);
    assert.deepEqual(host.approvals.list(), []);
    const result = await settle(host, entry, input.id);
    assert.equal(result.state, 'succeeded', JSON.stringify(result));
    assert.deepEqual(result.notices, []);
    const output = asset.parse(await value(host, 'asset.get', { id: input.id }));
    assert.equal(output.mime, source.mime);
    assert.deepEqual(output.provenance?.sourceIds, [source.id]);
    assert.equal(output.provenance?.operation, entry.edit);
    const provenance = z.object({ engine: z.object({ id: z.string(), version: z.string() }) }).parse(output.provenance?.params);
    assert.deepEqual(provenance.engine, { id: entry.slug + '-cli', version: entry.release.version });
    assert.deepEqual(await readFile(host.library.locate(source).path), entry.source.bytes);
    verifyScope(context, entry);
    assert.deepEqual(await readdir(join(context.root, 'work', 'modules', entry.slug)), []);
  }));

  test(entry.slug + ' refuses ambient paths before approval or execution and preserves typed failure details', posix, () => withCraft(entry, async (host, context) => {
    const source = await importAsset(host, entry.source);
    const run = (command: string, params: object) => ({ id: randomUUID(), assetId: source.id, steps: [{ command, params }] });
    const tool = entry.ns + '.run_command';
    const refused = await ask(host, tool, run('file.open', { nested: [{ path: '/etc/hosts' }] }));
    assert.ok(!refused.ok && refused.code === 'invalid_input' && /absolute path/.test(refused.message));
    assert.deepEqual(host.approvals.list(), []);
    assert.equal(context.launches.length, 1);
    for (const failure of [{ status: 503, command: 'test.busy', code: 'unavailable' }, { status: 422, command: 'test.invalid', code: 'invalid_input' }]) {
      const input = run(failure.command, {});
      await value(host, tool, input);
      const job = await settle(host, entry, input.id);
      assert.equal(job.state, 'failed');
      assert.equal(job.code, failure.code);
      assert.equal(job.message, entry.slug + ' reports ' + failure.status + '.');
      assert.equal(Boolean(job.errorId), failure.status === 503);
      assert.deepEqual(job.resultAssetIds, []);
    }
  }));

  test(entry.slug + ' cancels its process and removes staging before marking the job cancelled', posix, () => withCraft(entry, async (host, context) => {
    const source = await importAsset(host, entry.source);
    const id = randomUUID();
    await value(host, entry.ns + '.run_command', { id, assetId: source.id, steps: [{ command: 'test.wait', params: {} }] });
    await waitForCommand(context.log, 'test.wait');
    const tool = entry.ns + '.job.cancel';
    const cancelled = await ask(host, tool, { id });
    assert.ok(cancelled.ok, JSON.stringify(cancelled));
    assert.deepEqual(host.approvals.list(), []);
    const job = await settle(host, entry, id);
    assert.equal(job.state, 'cancelled');
    assert.deepEqual(job.resultAssetIds, []);
    assert.equal(job.errorId, null);
    assert.deepEqual(await readdir(join(context.root, 'work', 'modules', entry.slug)), []);
  }));

  test(entry.slug + ' rejects an MCP session with a version other than the pinned CLI version', posix, () => withCraft(entry, async (host, context) => {
    await writeFile(context.config, JSON.stringify({ engine: entry.slug, version: entry.release.version, sessionVersion: '1.2.3', log: context.log }));
    const source = await importAsset(host, entry.source);
    const id = randomUUID();
    await value(host, entry.edit, { id, assetId: source.id, ...entry.input });
    const job = await settle(host, entry, id);
    assert.equal(job.state, 'failed');
    assert.equal(job.code, 'unavailable');
    assert.match(job.message ?? '', /headless mode did not report version/);
    assert.equal(job.errorId, null);
    assert.deepEqual(job.resultAssetIds, []);
  }));

  test(entry.slug + ' fails closed on missing binaries, bad overrides, wrong versions and missing sandbox', posix, async () => {
    const root = await mkdtemp(join(tmpdir(), 'sanaa-craft-missing-'));
    try {
      const context = await setup(root, entry);
      const { options, program, launcher } = context;
      const signal = AbortSignal.timeout(5000);
      const invalid = entry.build({ ...options, override: 'not-absolute' });
      assert.ok(!(await invalid.status(signal)).ready);
      const engine = entry.build(options);
      await replaceVersion(context, entry);
      const mismatched = await engine.status(signal);
      assert.ok(!mismatched.ready && /1\.2\.3 is unsupported/.test(mismatched.message));
      const launcherScript = await readFile(launcher, 'utf8');
      await rm(launcher);
      const noSandbox = await engine.status(signal);
      assert.ok(!noSandbox.ready && /macOS sandbox/.test(noSandbox.message));
      await writeFile(launcher, launcherScript, { mode: 0o755 });
      await rm(program);
      await checkMissing(root, entry, options);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
}

async function waitForCommand(log: string, command: string) {
  for (let attempt = 0; attempt < 250; attempt++) {
    if ((await readFile(log, 'utf8')).includes('"command":"' + command + '"')) return;
    await wait(10);
  }
  throw new Error('The fake engine did not receive ' + command + '.');
}

async function replaceVersion(context: Awaited<ReturnType<typeof setup>>, entry: Case) {
  await writeFile(context.config, JSON.stringify({ engine: entry.slug, version: '1.2.3', log: context.log }));
}

async function checkMissing(root: string, entry: Case, options: Parameters<Case['build']>[0]) {
  const definition = moduleFor(entry, options);
  const host = await composeAt(root, [definition]);
  try {
    const result = await call(host, 'modules.install', { id: entry.slug });
    assert.ok(!result.ok && result.code === 'unavailable');
    assert.match(result.message, /is not installed/);
    assert.equal(host.registry.has(entry.edit), false);
  } finally { await host.close(); }
}

function verifyScope({ launches, root, program }: Awaited<ReturnType<typeof setup>> & { root: string }, entry: Case) {
  const [version, edit] = launches;
  assert.ok(version && edit && launches.length === 2);
  assert.equal(edit.command, program);
  assert.deepEqual(version.scope, { readable: [], writable: [] });
  const [job] = edit.scope.readable;
  assert.ok(job && resolve(job).startsWith(join(root, 'work', 'modules', entry.slug, 'job-')));
  assert.equal(edit.scope.staging, job);
  assert.deepEqual(edit.scope.writable, [join(job, 'out'), join(job, 'home')]);
  assert.deepEqual(edit.args, ['mcp', '--automation-read-root', join(job, 'in'), '--automation-write-root', join(job, 'out')]);
  assert.match(edit.profile, /\(deny network\*\)/);
  assert.match(edit.profile, /\(deny file-read\*\)/);
  assert.match(edit.profile, /\(deny file-write\*\)/);
  const reads = edit.profile.split('\n').filter(line => line.startsWith('(allow file-read* ')).join('\n');
  const writes = edit.profile.split('\n').find(line => line.startsWith('(allow file-write* ')) ?? '';
  assert.ok(reads.includes('"' + dirname(program) + '"') && reads.includes('/job-'));
  assert.ok(!reads.includes('"' + root + '"') && !writes.includes(dirname(program)));
}

test('DeckCraft inspects, edits and reopens native slides and exports a PDF; Library refuses a generic ZIP', posix, () => withCraft(cases[1], async (host, context) => {
  await assert.rejects(host.files.stage(powerPoint.subarray(0, 40), { name: 'damaged.pptx' }), { code: 'invalid_input' });
  await assert.rejects(host.files.stage(genericZip, { name: 'not.pptx' }), { code: 'invalid_input' });
  const source = await importAsset(host, { name: 'Native.deckcraft', bytes: nativeDeck });
  assert.equal(source.mime, 'application/x-craft-project');
  const editId = randomUUID();
  await value(host, 'deck.add_slide', { id: editId, assetId: source.id, title: 'Next slide' });
  assert.equal((await settle(host, cases[1], editId)).state, 'succeeded');
  assert.equal(asset.parse(await value(host, 'asset.get', { id: editId })).mime, 'application/x-craft-project');
  await value(host, 'asset.rename', { id: editId, name: 'Renamed slides' });
  const inspected = await value(host, 'deck.inspect', { assetId: editId });
  assert.deepEqual(inspected, { assetId: editId, inspection: '{"slides":[{"title":"First slide"}]}' });
  const pdfId = randomUUID();
  await value(host, 'deck.export', { id: pdfId, assetId: editId, layout: 'handouts', perPage: 2, stripMetadata: false });
  assert.equal((await settle(host, cases[1], pdfId)).state, 'succeeded');
  assert.equal(asset.parse(await value(host, 'asset.get', { id: pdfId })).mime, 'application/pdf');
  const log = await readFile(context.log, 'utf8');
  assert.match(log, /"command":"file.export","params":\{"layout":"handouts","perPage":2,"path":"\/[^"]+\/out\/result.pdf","format":"pdf"}/);
  // A slide added without a position goes after the one the deck already has.
  assert.match(log, /"command":"slide.new","params":\{"at":1,"title":"Next slide"\}/);
  assert.doesNotMatch(log, /stripMetadata/);
  assert.equal((await importAsset(host, { name: 'PowerPoint.pptx', bytes: powerPoint })).mime, pptxMime);
}));

test('DeckCraft stages a Library picture and places it clear of the title, on a new or a chosen slide', posix, () => withCraft(cases[1], async (host, context) => {
  const source = await importAsset(host, cases[1].source);
  const picture = await importAsset(host, { name: 'Poster.png', bytes: pngBytes(12, 17) });
  const added = randomUUID();
  await value(host, 'deck.add_slide', { id: added, assetId: source.id, title: 'Next steps', picture: { assetId: picture.id } });
  assert.equal((await settle(host, cases[1], added)).state, 'succeeded');
  assert.deepEqual(asset.parse(await value(host, 'asset.get', { id: added })).provenance?.sourceIds, [source.id, picture.id]);
  const placed = randomUUID();
  await value(host, 'deck.add_picture', { id: placed, assetId: added, slide: 2, picture: { assetId: picture.id, rect: [0, 0, 100, 100] } });
  assert.equal((await settle(host, cases[1], placed)).state, 'succeeded');
  const calls = (await readFile(context.log, 'utf8')).trim().split('\n')
    .map(line => z.object({ command: z.string(), params: z.record(z.string(), z.unknown()) }).safeParse(JSON.parse(line)))
    .flatMap(line => line.success ? [line.data] : []);
  const [below, inside] = calls.filter(call => call.command === 'shape.setBounds').map(call => call.params as Record<'x' | 'y' | 'w' | 'h', number>);
  assert.ok(below && inside);
  // Under the title (y 29 to 133), inside the 960 by 540 slide, in the picture's own proportions.
  assert.ok(below.y > 133 && below.y + below.h <= 540 && Math.abs(below.x + below.w / 2 - 480) < 0.01);
  for (const box of [below, inside]) assert.ok(Math.abs(box.w / box.h - 342.94 / 486) < 0.001);
  assert.ok(Math.abs(inside.h - 100) < 0.01 && Math.abs(inside.x + inside.w / 2 - 50) < 0.01);
  assert.deepEqual(calls.filter(call => call.command === 'slide.go').map(call => call.params), [{ index: 2 }]);
  const vector = await importAsset(host, { name: 'Logo.svg', bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>') });
  const refused = await ask(host, 'deck.add_picture', { id: randomUUID(), assetId: source.id, slide: 0, picture: { assetId: vector.id } });
  assert.ok(!refused.ok && /PNG, JPEG, WebP or GIF/.test(refused.message), JSON.stringify(refused));
}));

test('EffectCraft lists effects and passes normalized rendering options to its pinned CLI', posix, () => withCraft(cases[0], async (host, context) => {
  const listed = await value(host, 'effect.list', { filter: 'Gaussian' });
  assert.deepEqual(listed, { effects: '[{"id":"ec.blur.gaussian","name":"Gaussian Blur"}]' });
  const read = context.launches[1];
  assert.ok(read?.scope.staging);
  assert.deepEqual(read.scope.writable, [join(read.scope.staging, 'home')]);
  assert.ok(await value(host, 'effect.describe_command', { command: 'effect.apply' }));
  const source = await importAsset(host, cases[0].source);
  const id = randomUUID();
  await value(host, 'effect.export', { id, assetId: source.id, format: 'hevc', resolution: 'half', audio: 'off' });
  assert.equal((await settle(host, cases[0], id)).state, 'succeeded');
  const calls = await readFile(context.log, 'utf8');
  assert.match(calls, /"command":"effect.list","params":\{"filter":"Gaussian"/);
  assert.match(calls, /"command":"renderQueue.add","params":\{"resolution":"half","audio":"off","format":"hevc","output":/);
}));

test('The Modules catalog offers the pinned download and notices on macOS and Linux x64, and reports unavailable on Windows', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-craft-install-'));
  try {
    for (const platform of ['darwin-arm64', 'linux-x64', 'win32-x64'] as const) {
      await checkCatalog(root, platform);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

async function checkCatalog(root: string, platform: 'darwin-arm64' | 'linux-x64' | 'win32-x64') {
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false,
    engineInstaller: createEngineInstaller({ root, platform }) });
  try {
    for (const entry of cases) {
      const engine = host.modules.catalog().find(item => item.id === entry.slug)?.engine;
      assert.ok(engine);
      assert.equal(engine.version, entry.release.version);
      assert.ok(engine.notices?.some(notice => notice.name === 'LICENSE-MIT'));
      assert.ok(engine.notices?.some(notice => notice.name === 'NOTICE'));
      const build = entry.release.artifacts[platform];
      assert.equal(engine.state, platform === 'win32-x64' ? 'unavailable_platform' : 'absent');
      // A module with an editor page downloads that page's files with its engine.
      assert.equal(engine.sizeBytes, build && build.size + (entry.web?.artifacts[platform]?.size ?? 0));
    }
  } finally { await host.close(); }
}
