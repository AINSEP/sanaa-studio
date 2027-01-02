import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { engineArtifact, isNativeCraftAsset, pptxMime, psdMime, Refusal, type Asset, type ModuleActivation, type ModuleAsset } from '@sanaa/contracts';
import { documentRuntime, type DocumentEngine, type DocumentPlan } from '@sanaa/craft/document';
import { engineJson } from '@sanaa/craft/output';
import { z } from 'zod';
import { deferred } from '../../../development/test-support/deferred.js';
import { zipArchive } from '../../../development/test-support/zip.js';
import { createConfinement } from '../src/adapters/craft/confined.js';
import { documentSession } from '../src/adapters/craft/document.js';
import { readImageHeader } from '../src/adapters/craft/image-header.js';
import { createPrivateMetadata } from '../src/adapters/craft/metadata.js';
import { pinnedVersion } from '../src/adapters/craft/pinned.js';
import { macProfile, macSandbox, platformSandbox, type SandboxScope } from '../src/adapters/craft/sandbox.js';
import { productionPdfFiles } from '../src/composition/modules.js';
import { readCaptionWave } from '../src/adapters/media/caption-wave.js';
import { createMediaFiles } from '../src/adapters/media/files.js';
import { checkZipDocument } from '../src/adapters/media/zip-documents.js';
import { psdBytes } from './fixtures/photocraft.js';

const signal = new AbortController().signal;
const release = { id: 'testcraft', version: '1.2.3', artifacts: {}, sandbox: 'staging-only' } as const;
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

async function directory(context: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-craft-harness-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('release policy parses and version checks accept only the configured build suffix rule', async () => {
  assert.equal(engineArtifact.parse(release).sandbox, 'staging-only');
  assert.equal(engineArtifact.safeParse({ ...release, sandbox: 'stage-only' }).success, false);
  pinnedVersion({ ...release, versionOutput: 'build-suffix' }, 'TestCraft')('1.2.3 (abcdef build)');
  assert.throws(() => pinnedVersion(release, 'TestCraft')('1.2.3 (abcdef build)'), { code: 'unavailable' });
  assert.throws(() => pinnedVersion({ ...release, versionOutput: 'build-suffix' }, 'TestCraft')('1.2.4 (abcdef build)'), { code: 'unavailable' });
  const launcher = createConfinement({ root: tmpdir(), label: 'TestCraft', platform: 'linux', sandbox: release.sandbox,
    overrides: { sandbox: platformSandbox({ label: 'TestCraft', platform: 'linux', policy: release.sandbox, probeProcess: async () => '' }) } });
  await assert.rejects(launcher.sandbox.wrap({ command: process.execPath, args: ['--version'] }, { readable: [], writable: [] }),
    { code: 'unavailable', message: 'TestCraft requires a Linux sandbox. Bubblewrap probe: the probe did not confirm filesystem isolation.' });
});

test('Seatbelt retains exact system paths and keeps a custom program’s siblings outside its job and version scopes', async context => {
  const root = await directory(context);
  const install = join(root, 'install');
  const program = join(install, 'program');
  const work = join(root, 'work');
  const staging = join(work, 'job');
  await Promise.all([mkdir(install), mkdir(staging, { recursive: true })]);
  await writeFile(program, '', { mode: 0o700 });
  const options = { hidden: [], home: root, work, launcher: process.execPath, policy: 'staging-only' } as const;
  const sandbox = macSandbox({ ...options, hidden: [] });
  const custom = macSandbox({ ...options, hidden: [], programFileOnly: true });
  const version = await custom.wrap({ command: program, args: ['--version'] }, { readable: [], writable: [] });
  const customJob = await custom.wrap({ command: program, args: [] }, { staging, readable: [staging], writable: [staging] });
  const job = await sandbox.wrap({ command: program, args: [] }, { staging, readable: [staging], writable: [staging] });
  const allows = (args: readonly string[]) => (args[1] ?? '').split('\n').filter(line => line.startsWith('(allow file-read* ')).join('\n');
  for (const launch of [version, customJob]) {
    assert.doesNotMatch(allows(launch.args), /\(subpath "[^"]*\/install"\)/);
    assert.match(allows(launch.args), /\(literal "[^"]*\/install\/program"\)/);
  }
  assert.match(allows(job.args), /\(subpath "[^"]*\/install"\).*\(subpath "[^"]*\/job"\)/);
  assert.match(allows(job.args), /\(literal "\/"\) \(literal "\/var"\) \(literal "\/tmp"\) \(literal "\/etc"\)/);
  assert.match(job.args[1] ?? '', /\(deny network\*\)/);
});

test('a staging-only profile refuses caller scope outside the current job', async context => {
  const root = await directory(context);
  const work = join(root, 'work');
  const staging = join(work, 'job');
  const outside = join(work, 'another-job');
  await Promise.all([mkdir(staging, { recursive: true }), mkdir(outside, { recursive: true })]);
  const scope = { staging, readable: [staging, outside], writable: [staging] };
  const policy = 'staging-only';
  const command = process.execPath;
  assert.throws(() => macProfile({ program: command, home: root, hidden: [], work, policy, ...scope }),
    { code: 'unavailable', message: /outside the job/ });
  const sandbox = macSandbox({ hidden: [], home: root, launcher: command, work, policy });
  await assert.rejects(sandbox.wrap({ command, args: [] }, scope), { code: 'unavailable' });
  await assert.rejects(sandbox.wrap({ command, args: [] }, { ...scope, staging: root, readable: [root] }),
    { code: 'unavailable', message: /outside Sanaa/ });
});

test('session stages only files matching their Library type and validates plain JSON outputs', async context => {
  const root = await directory(context);
  const session = await documentSession({ directory: root, signal });
  const path = join(root, 'source');
  await writeFile(path, gif);
  const source = await session.stage({ source: { path, mime: 'image/gif' }, name: 'source.gif' });
  assert.deepEqual(await readFile(source), gif);
  await assert.rejects(session.stage({ source: { path, mime: 'image/png' }, name: 'wrong.png' }), { code: 'invalid_input' });
  const output = session.output('result.json');
  assert.equal(output, join(session.folders.output, 'result.json'));
  await writeFile(output, '[true,42,{"name":"a plain export"}]');
  await session.validate({ path: output, mime: 'application/json' });
  await truncate(output, 160 * 1024 ** 2 + 1);
  await assert.rejects(session.validate({ path: output, mime: 'application/json' }), { code: 'invalid_input', message: /160 MiB/ });
  await writeFile(output, '[broken');
  await assert.rejects(session.validate({ path: output, mime: 'application/json' }), { code: 'invalid_input', message: /JSON syntax/ });
  assert.throws(() => session.output('../escape.json'), { code: 'invalid_input' });
});

test('output checks refuse hard links, symlinks, sibling files and a replaced out directory', { skip: process.platform === 'win32' }, async context => {
  const root = await directory(context);
  const session = await documentSession({ directory: root, signal });
  const sibling = join(root, 'sibling.json');
  await writeFile(sibling, '{}');
  const hard = session.output('hard.json');
  const soft = session.output('soft.json');
  await Promise.all([link(sibling, hard), symlink(sibling, soft)]);
  for (const path of [sibling, hard, soft]) {
    await assert.rejects(session.validate({ path, mime: 'application/json' }), /regular file inside its output folder/);
  }
  const replaced = join(root, 'old-out');
  await rename(session.folders.output, replaced);
  await symlink(replaced, session.folders.output);
  await assert.rejects(session.validate({ path: hard, mime: 'application/json' }), /inside its output folder/);
});

test('directory exports are collected as sorted files directly in out/', async context => {
  const session = await documentSession({ directory: await directory(context), signal });
  const folder = session.output('maps');
  await mkdir(folder);
  await Promise.all(['normal.gif', 'color.gif'].map(name => writeFile(join(folder, name), gif)));
  const files = await session.collect('maps', 'image/gif');
  assert.deepEqual(files.map(path => basename(path)), ['color.gif', 'normal.gif']);
  await Promise.all(files.map(path => session.validate({ path, mime: 'image/gif' })));
  await Promise.all(Array.from({ length: 641 }, (_, index) => writeFile(join(folder, index + '.gif'), gif)));
  await assert.rejects(session.collect('maps', 'image/gif'), { code: 'invalid_input', message: /640 files/ });
  await rm(folder, { recursive: true });
});

const presentation = zipArchive([{ name: '[Content_Types].xml' }, { name: 'ppt/presentation.xml' }]);
const idml = 'application/vnd.adobe.indesign-idml-package';
const documents: readonly [string, Asset['mime'], Buffer][] = [
  ['slides.pptx', pptxMime, presentation],
  ['sample.fig', 'application/x-figma', Buffer.from('fig-kiwi example')],
  ['archive.fig', 'application/x-figma', zipArchive([{ name: 'canvas.fig', data: 'fig-kiwi data' }])],
  ['sample.penpot', 'application/x-penpot', zipArchive([{ name: 'manifest.json', data: '{"type":"penpot/export-files"}' }])],
  ['sample.idml', idml, zipArchive([{ name: 'mimetype', data: idml }, { name: 'designmap.xml' }])],
  ['sample.json', 'application/json', Buffer.from('{"any":"object"}')],
  ['sample.xml', 'application/xml', Buffer.from('<?xml version="1.0"?><sample value="hello"/>')],
  ['sample.gif', 'image/gif', gif],
];

test('Library uploads validate new signatures and refuse damaged PPTX and JSON as input', async context => {
  const files = await createMediaFiles(await directory(context));
  context.after(files.close);
  for (const [name, mime, bytes] of documents) {
    const { uploadId } = await files.stage(bytes, { name });
    assert.equal((await files.accept(uploadId)).mime, mime);
  }
  await assert.rejects(files.stage(presentation.subarray(0, 40), { name: 'bad.pptx' }), { code: 'invalid_input' });
  await assert.rejects(files.stage(zipArchive([{ name: 'unrelated.xml' }]), { name: 'bad.pptx' }), { code: 'invalid_input' });
  for (const [name, , bytes] of documents.filter(([name]) => ['archive.fig', 'sample.penpot', 'sample.idml'].includes(name))) {
    await assert.rejects(files.stage(bytes.subarray(0, bytes.length - 22), { name }), { code: 'invalid_input' });
  }
  const badJson = await files.stage(Buffer.from('{"truncated":'), { name: 'bad.json' });
  await assert.rejects(files.accept(badJson.uploadId), { code: 'invalid_input' });
  await assert.rejects(files.stage(Buffer.from('not XML'), { name: 'bad.xml' }), { code: 'invalid_input' });
});

test('ZIP validation reads only the checked prefix of a borrowed file', async context => {
  const path = join(await directory(context), 'appended.pptx');
  await writeFile(path, Buffer.concat([presentation, Buffer.alloc(64 * 1024)]));
  const file = await open(path, 'r');
  context.after(() => file.close());
  await checkZipDocument(file, { bytes: presentation.length, mime: pptxMime });
});

test('a ZIP file read error retains its I/O code', async context => {
  const path = join(await directory(context), 'closed.pptx');
  await writeFile(path, presentation);
  const file = await open(path, 'r');
  await file.close();
  await assert.rejects(checkZipDocument(file, { bytes: presentation.length, mime: pptxMime }), { code: 'EBADF' });
});

test('GIF filing removes comment and application metadata while keeping image blocks and frame controls', async context => {
  const root = await directory(context);
  const path = join(root, 'edited.gif');
  const comment = Buffer.concat([Buffer.from([0x21, 0xfe, 4]), Buffer.from('GPS!'), Buffer.from([0])]);
  const original = Buffer.concat([gif.subarray(0, -1), comment, gif.subarray(-1)]);
  await writeFile(path, original);
  const file = await createPrivateMetadata({})({ path, directory: root, stripMetadata: false });
  assert.deepEqual(await readFile(file.path), gif);
  assert.deepEqual(await readFile(path), original);
  await file.dispose();
});

test('unparseable engine text and schema mismatches report the engine’s message', () => {
  assert.throws(() => engineJson('Could not open this document.'), { code: 'invalid_input', message: 'Could not open this document.' });
  assert.throws(() => engineJson('{"error":"Document is locked"}', z.object({ pages: z.int() })),
    { code: 'invalid_input', message: /Document is locked/ });
});

const sourceId = '2cbe021b-7983-4875-b0b0-d68d7b294f58';
const resultId = 'fdfcaf4d-ab8f-4f70-adb5-f267505651cd';
const caller = { caller: 'owner' } as const;
const plan: DocumentPlan<null> = {
  id: resultId, assetId: sourceId, operation: 'probe.edit', format: 'pdf', suffix: 'edited',
  steps: [], request: {}, input: null, stripMetadata: false,
};

function runtime(services: ModuleActivation['services'], engine: Partial<DocumentEngine<null, null, string>> = {}) {
  const asset: ModuleAsset = { assetId: sourceId, path: '/source.pdf', name: 'source.pdf', mime: 'application/pdf', kind: 'document', probe: {} };
  const entry = { id: 'probe.inspect', label: 'Inspect', params: '{}' };
  const definition = { manifest: { id: 'probe', version: '1.0.0', label: 'Probe', description: 'Probe', toolNamespace: 'probe', routes: [], tools: [], slots: [] } };
  const file = (key: string) => ({ path: '/out/' + key + '.pdf', key, extension: 'pdf' });
  return documentRuntime({
    definition, catalog: { version: '1.2.3', commands: [entry], byId: new Map([[entry.id, entry]]) }, tools: () => ({ tools: [], derived: {} }),
    engine: { status: async () => ({ ready: true, engine: { id: release.id, version: release.version } }),
      edit: async () => ({ files: [file('first'), file('second')] }), inspect: async () => 'ok', ...engine },
  }, { signal, services: { ...services, library: { ...services.library, read: async () => asset } } });
}

function sampleServices(publishMany: ModuleActivation['services']['library']['publishMany']): ModuleActivation['services'] {
  return {
    staging: async () => ({ directory: '/job', dispose: async () => {} }),
    report: () => 'ERR-TEST',
    library: { read: async () => { throw new Refusal('not_found', 'No Library asset.'); }, publishMany },
  };
}

test('document jobs keep caller IDs, derive only additional IDs and forward the metadata override', async () => {
  const published = deferred<Parameters<ModuleActivation['services']['library']['publishMany']>[0]>();
  const jobs = runtime(sampleServices(async batch => {
    published.resolve(batch);
    return { resultAssetIds: batch.outputs.map(output => output.id), notices: [] };
  }));
  try {
    await assert.rejects(jobs.queue({ ...plan, id: sourceId }, caller), { code: 'invalid_input' });
    await jobs.queue(plan, caller);
    const batch = await published.promise;
    assert.equal(batch.stripMetadata, false);
    assert.deepEqual(batch.outputs.map(output => output.id), [
      resultId, 'cdeeea84-2a8e-8341-810d-17d2a7186422',
    ]);
    assert.deepEqual(batch.outputs[0]?.provenance.sourceIds, [sourceId]);
  } finally { await jobs.dispose(); }
});

test('a third inspection waits its turn, and disposing aborts and drains both live reads', async () => {
  const entered = deferred<void>();
  let count = 0;
  const jobs = runtime(sampleServices(async () => ({ resultAssetIds: [], notices: [] })), {
    inspect: async ({ signal }) => {
      if (++count === 2) entered.resolve();
      await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      signal.throwIfAborted();
      return 'done';
    },
  });
  const request = { assetIds: [sourceId], input: null };
  const active = Promise.allSettled([jobs.inspect(request, caller), jobs.inspect(request, caller)]);
  await entered.promise;
  const third = Promise.allSettled([jobs.inspect(request, caller)]);
  assert.equal(await Promise.race([third.then(() => 'answered'), new Promise(resolve => setTimeout(resolve, 100, 'waiting'))]), 'waiting');
  assert.equal(count, 2, 'No third engine starts while two run.');
  await jobs.dispose();
  assert.deepEqual([...await active, ...await third].map(result => result.status), ['rejected', 'rejected', 'rejected']);
});

test('a call that is already aborted when it would have to wait is refused at once', async () => {
  const entered = deferred<void>();
  const release = deferred<void>();
  let count = 0;
  const jobs = runtime(sampleServices(async () => ({ resultAssetIds: [], notices: [] })), {
    inspect: async () => { if (++count === 2) entered.resolve(); await release.promise; return 'done'; },
  });
  const request = { assetIds: [sourceId], input: null };
  try {
    const active = Promise.all([jobs.inspect(request, caller), jobs.inspect(request, caller)]);
    await entered.promise;
    const signal = AbortSignal.abort(new Refusal('unavailable', 'The caller has gone.'));
    const late = jobs.inspect(request, { ...caller, signal }).then(() => 'answered', (error: Error) => error.message);
    assert.equal(await Promise.race([late, new Promise(resolve => setTimeout(resolve, 100, 'waiting'))]), 'The caller has gone.');
    release.resolve();
    assert.deepEqual(await active, ['done', 'done']);
    assert.equal(await jobs.inspect(request, caller), 'done', 'The refused call left no turn taken.');
    assert.equal(count, 3, 'No engine started for the refused call.');
  } finally { release.resolve(); await jobs.dispose(); }
});


test('source-free reads and shared factories carry the engine contracts and existing namespaces', async () => {
  const jobs = runtime(sampleServices(async () => ({ resultAssetIds: [], notices: [] })), {
    inspect: async () => { throw new Error('The source-free read must use the engine read port.'); },
    read: async work => { assert.equal(work.input, null); return 'available'; },
  });
  try {
    assert.equal(await jobs.read(null, caller), 'available');
    const [get, cancel] = jobs.jobTools();
    assert.deepEqual([get?.id, get?.risk, cancel?.id, cancel?.approval], ['probe.job.get', 'read', 'probe.job.cancel', undefined]);
    const [list, describe] = jobs.catalogTools();
    assert.deepEqual([list?.id, describe?.id, describe?.example.command], ['probe.list_commands', 'probe.describe_command', 'probe.inspect']);
    assert.deepEqual(await list?.execute({}, caller), { catalog: '1.2.3', next: null, commands: [{ id: 'probe.inspect', label: 'Inspect' }] });
  } finally { await jobs.dispose(); }
});

test('source and output raster headers must fit the Craft dimensions', async context => {
  const root = await directory(context);
  const session = await documentSession({ directory: root, signal });
  const source = join(root, 'raster.gif');
  for (const [width, height] of [[16_385, 1], [16_385, 16_000]] as const) {
    const bytes = Buffer.from(gif);
    bytes.writeUInt16LE(width, 6);
    bytes.writeUInt16LE(height, 8);
    await writeFile(source, bytes);
    await assert.rejects(session.stage({ source: { path: source, mime: 'image/gif' }, name: 'source.gif' }), { code: 'invalid_input', message: /268 megapixels/ });
    const path = session.output('render.gif');
    await writeFile(path, bytes);
    await assert.rejects(session.validate({ path, mime: 'image/gif' }), { code: 'invalid_input', message: /16384 pixels/ });
  }
});

test('header and caption readers open only regular local files', { skip: process.platform === 'win32' }, async context => {
  const root = await directory(context);
  const [file, linked] = [join(root, 'real.gif'), join(root, 'linked.gif')];
  await writeFile(file, gif);
  await symlink(file, linked);
  assert.deepEqual(await readImageHeader(file), { format: 'gif', width: 1, height: 1 });
  for (const path of [linked, join(root, 'missing.gif')]) {
    await assert.rejects(readImageHeader(path), { code: 'invalid_input', message: /regular file/ });
    await assert.rejects(readCaptionWave(path, async () => undefined), { code: 'invalid_input', message: /regular file/ });
  }
});

test('a PSD canvas must fit the same Craft dimensions', async context => {
  const root = await directory(context);
  const session = await documentSession({ directory: root, signal });
  const source = join(root, 'layers.psd');
  await writeFile(source, psdBytes(16_384, 1));
  await session.stage({ source: { path: source, mime: psdMime }, name: 'fits.psd' });
  await writeFile(source, psdBytes(16_385, 1));
  await assert.rejects(session.stage({ source: { path: source, mime: psdMime }, name: 'wide.psd' }), { code: 'invalid_input', message: /16384 pixels/ });
  const path = session.output('wide.psd');
  await writeFile(path, psdBytes(1, 16_385));
  await assert.rejects(session.validate({ path, mime: psdMime }), { code: 'invalid_input', message: /16384 pixels/ });
  await writeFile(path, '8BPS');
  await assert.rejects(session.validate({ path, mime: psdMime }), { code: 'invalid_input', message: /does not match/ });
});

test('a small source budget refuses before copying, and using an output moves it into in/', async context => {
  const root = await directory(context);
  const session = await documentSession({ directory: root, signal, diskBytes: gif.length + 1 });
  const source = join(root, 'source.gif');
  await writeFile(source, Buffer.concat([gif, gif]));
  await assert.rejects(session.stage({ source: { path: source, mime: 'image/gif' }, name: 'too-big.gif' }), { code: 'invalid_input', message: /disk space/ });
  const path = session.output('extracted.gif');
  await writeFile(path, gif);
  const staged = await session.useOutput({ path, mime: 'image/gif', name: 'derived.gif' });
  assert.equal(dirname(staged), session.folders.input);
  assert.deepEqual(await readdir(session.folders.output), []);
  assert.deepEqual(await readFile(staged), gif);
});

test('project metadata identifies native assets and takes precedence over the display name', () => {
  const native = { mime: 'application/x-craft-project', name: 'drawing.figcraft' } as const;
  assert.equal(isNativeCraftAsset(native, 'figcraft'), true);
  assert.equal(isNativeCraftAsset({ ...native, provenance: { sourceIds: [], operation: 'asset.import', params: { engine: 'designcraft' } } }, 'figcraft'), false);
  assert.equal(isNativeCraftAsset({ ...native, name: 'renamed', provenance: { sourceIds: [], operation: 'fig.export', params: { format: 'figcraft' } } }, 'figcraft'), true);
});

test('a project file without an engine in its history belongs to the engine that writes its extension', () => {
  const mime = 'application/x-craft-project' as const;
  const owners = { 'Wood.mcraft': 'materialcraft', 'Wood.SBS': 'materialcraft', 'Crate.tcraft': 'texturecraft', 'Trip.fcproj': 'filmcraft',
    'Photo.pcraft': 'photocraft', 'Song.scraftz': 'soundcraft', 'Talk.deckcraft': 'deckcraft' };
  for (const [name, owner] of Object.entries(owners)) {
    for (const engine of new Set(Object.values(owners))) assert.equal(isNativeCraftAsset({ mime, name }, engine), engine === owner, name + ' ' + engine);
    assert.equal(isNativeCraftAsset({ mime: 'application/json', name }, owner), false, name);
  }
  const importReceipt = { uploadId: randomUUID(), name: 'Crate.tcraft', folderId: null };
  assert.equal(isNativeCraftAsset({ mime, name: 'Renamed', importReceipt }, 'texturecraft'), true);
  const made = (operation: string, params = {}) => ({ mime, name: 'Renamed', provenance: { sourceIds: [], operation, params } });
  assert.equal(isNativeCraftAsset(made('texture.generate'), 'texturecraft'), true);
  assert.equal(isNativeCraftAsset(made('material.generate', { format: 'mcraft' }), 'materialcraft'), true);
  assert.equal(isNativeCraftAsset(made('deck.add_slide'), 'deckcraft'), true);
  assert.equal(isNativeCraftAsset(made('deck.add_slide'), 'designcraft'), false);
});

test('PdfCraft filing and probing reuse the supplied launch and a writable batch root', { skip: process.platform === 'win32' }, async context => {
  const root = await directory(context);
  const work = join(root, 'work', 'filing');
  const program = join(root, 'fake-pdfcraft');
  const fixture = new URL('./fixtures/pdf-filing.mjs', import.meta.url);
  await mkdir(work, { recursive: true });
  await writeFile(program, '#!/bin/sh\nexec "' + process.execPath + '" "' + fixture.pathname + '" "$@"\n', { mode: 0o700 });
  const scopes: SandboxScope[] = [];
  const confinement = createConfinement({ root, label: 'PdfCraft', overrides: { sandbox: {
    async wrap(launch, scope) { scopes.push(scope); return launch; },
    refusal: () => undefined,
  } } });
  const pdf = productionPdfFiles({ root, windows: false }, async () => ({ command: program, confinement }));
  const source = join(work, 'source.pdf');
  const output = join(work, 'clean.pdf');
  await writeFile(source, '%PDF-1.7\noriginal');
  assert.deepEqual(await pdf.probe(source), { pages: 2 });
  assert.equal(await pdf.clean({ source, output, directory: work, mime: 'application/pdf' }), output);
  assert.equal(await readFile(output, 'utf8'), '%PDF-1.7\nclean');
  assert.match(await readFile(source, 'utf8'), /original/);
  const [probe, ...batch] = scopes;
  assert.deepEqual(probe?.writable, [join(probe?.staging ?? '', 'home')]);
  assert.equal(batch.length, 2);
  for (const scope of batch) assert.deepEqual(scope.writable, [scope.staging]);
});

test('a job of 20 commands is queued, and a ninth and a twentieth job wait their turn behind it', async () => {
  let finish!: () => void;
  const held = new Promise<void>(resolve => { finish = resolve; });
  const ran: number[] = [];
  const jobs = runtime(sampleServices(async () => ({ resultAssetIds: [], notices: [] })), {
    edit: async ({ plan }) => { ran.push(plan.steps.length); await held; return { files: [] }; },
  });
  try {
    const job = (steps: number) => ({ ...plan, id: randomUUID(), assetId: null,
      steps: Array.from({ length: steps }, () => ({ command: 'probe.inspect', params: {} })) });
    const queued = [];
    for (let index = 0; index < 20; index++) queued.push(await jobs.queue(job(index ? 1 : 20), caller));
    assert.deepEqual(queued.map(job => job.state), Array(20).fill('queued'));
    finish();
    for (let attempt = 0; attempt < 200 && ran.length < 20; attempt++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.deepEqual(ran, [20, ...Array(19).fill(1)]);
  } finally { finish(); await jobs.dispose(); }
});
