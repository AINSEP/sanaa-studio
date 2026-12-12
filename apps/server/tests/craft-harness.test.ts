import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { engineArtifact, pptxMime, Refusal, type Asset, type ModuleActivation, type ModuleAsset } from '@sanaa/contracts';
import { documentRuntime, type DocumentEngine, type DocumentPlan } from '@sanaa/craft/document';
import { engineJson } from '@sanaa/craft/output';
import { z } from 'zod';
import { deferred } from '../../../development/test-support/deferred.js';
import { zipArchive } from '../../../development/test-support/zip.js';
import { createConfinement } from '../src/adapters/craft/confined.js';
import { documentSession } from '../src/adapters/craft/document.js';
import { createPrivateMetadata } from '../src/adapters/craft/metadata.js';
import { pinnedVersion } from '../src/adapters/craft/pinned.js';
import { macSandbox } from '../src/adapters/craft/sandbox.js';
import { createMediaFiles } from '../src/adapters/media/files.js';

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
  const launcher = createConfinement({ root: tmpdir(), label: 'TestCraft', platform: 'linux', sandbox: release.sandbox });
  await assert.rejects(launcher.sandbox.wrap({ command: process.execPath, args: ['--version'] }, { readable: [], writable: [] }),
    { code: 'unavailable', message: /TestCraft.*macOS sandbox/ });
});

test('Seatbelt retains exact system paths and keeps a custom program’s siblings outside its job and version scopes', async context => {
  const root = await directory(context);
  const install = join(root, 'install');
  const program = join(install, 'program');
  const work = join(root, 'job');
  await Promise.all([mkdir(install), mkdir(work)]);
  await writeFile(program, '', { mode: 0o700 });
  const sandbox = macSandbox({ hidden: [], home: root, launcher: process.execPath, policy: 'staging-only' });
  const custom = macSandbox({ hidden: [], home: root, launcher: process.execPath, policy: 'staging-only', programFileOnly: true });
  const version = await custom.wrap({ command: program, args: ['--version'] }, { readable: [], writable: [] });
  const customJob = await custom.wrap({ command: program, args: [] }, { readable: [work], writable: [work] });
  const job = await sandbox.wrap({ command: program, args: [] }, { readable: [work], writable: [work] });
  const allows = (args: readonly string[]) => (args[1] ?? '').split('\n').filter(line => line.startsWith('(allow file-read* ')).join('\n');
  for (const launch of [version, customJob]) {
    assert.doesNotMatch(allows(launch.args), /\(subpath "[^"]*\/install"\)/);
    assert.match(allows(launch.args), /\(literal "[^"]*\/install\/program"\)/);
  }
  assert.match(allows(job.args), /\(subpath "[^"]*\/install"\).*\(subpath "[^"]*\/job"\)/);
  assert.match(allows(job.args), /\(literal "\/"\) \(literal "\/var"\) \(literal "\/tmp"\) \(literal "\/etc"\)/);
  assert.match(job.args[1] ?? '', /\(deny network\*\)/);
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
});

const presentation = zipArchive([{ name: '[Content_Types].xml' }, { name: 'ppt/presentation.xml' }]);
const idml = 'application/vnd.adobe.indesign-idml-package';
const documents: readonly [string, Asset['mime'], Buffer][] = [
  ['slides.pptx', pptxMime, presentation],
  ['sample.fig', 'application/x-figma', Buffer.from('fig-kiwi example')],
  ['sample.penpot', 'application/x-penpot', zipArchive([{ name: 'manifest.json', data: '{"type":"penpot/export-files"}' }])],
  ['sample.idml', idml, zipArchive([{ name: 'mimetype', data: idml }])],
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
  await assert.rejects(files.stage(Buffer.from('{"truncated":'), { name: 'bad.json' }), { code: 'invalid_input' });
  await assert.rejects(files.stage(Buffer.from('not XML'), { name: 'bad.xml' }), { code: 'invalid_input' });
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
  const definition = { manifest: { id: 'probe', version: '1.0.0', label: 'Probe', description: 'Probe', toolNamespace: 'probe', routes: [], tools: [], slots: [] } };
  const file = (key: string) => ({ path: '/out/' + key + '.pdf', key, extension: 'pdf' });
  return documentRuntime({
    definition, catalog: { version: '1.2.3', commands: [], byId: new Map() }, tools: () => ({ tools: [], derived: {} }),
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

test('a third inspection is refused, and disposing aborts and drains both live reads', async () => {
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
  await assert.rejects(jobs.inspect(request, caller), { code: 'busy' });
  await jobs.dispose();
  assert.deepEqual((await active).map(result => result.status), ['rejected', 'rejected']);
});
