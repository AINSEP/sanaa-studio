import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import test from 'node:test';
import { asset, settingsDefaults } from '@sanaa/contracts';
import { finalStates, photoJob } from '@sanaa/photocraft/contracts';
import { fakePhotoEngine, photocraftModule, pngBytes } from '@sanaa/photocraft/testing';
import { locationLeaks } from '../src/adapters/images/location.js';
import { createSettingsStore } from '../src/adapters/sql/settings.js';
import { compose } from '../src/composition/index.js';
import { latitudeBytes, locatedJpeg, marks } from './fixtures/exif.js';

const { fullCliAccess, cliCapabilities } = settingsDefaults;

type Host = Awaited<ReturnType<typeof compose>>;
const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
const ask = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'agent');
async function value(host: Host, id: string, input: unknown) {
  const result = await call(host, id, input);
  assert.ok(result.ok, id + ': ' + JSON.stringify(result));
  return result.value;
}

/** A host whose PhotoCraft engine writes `output()` as every edited image, as a camera-tagged export would. */
async function withEngine(output: () => Buffer, work: (host: Host, source: string, root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-location-'));
  const fake = fakePhotoEngine();
  const engine = { ...fake.engine, async run(request: Parameters<typeof fake.engine.run>[0]) {
    const size = await fake.engine.run(request);
    await writeFile(request.output, output());
    return size;
  } };
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [photocraftModule({ engine })] });
  try {
    assert.ok((await call(host, 'modules.install', { id: 'photocraft' })).ok);
    const { uploadId } = await host.files.stage(pngBytes(40, 30));
    await work(host, asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name: 'Beach.png', folderId: null })).id, root);
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
}

async function exportJpeg(host: Host, source: string, stripMetadata?: boolean) {
  const { id } = photoJob.parse(await value(host, 'photo.export', { id: randomUUID(), assetId: source, format: 'jpeg', stripMetadata }));
  for (let attempt = 0; attempt < 500; attempt++) {
    const job = photoJob.parse(await value(host, 'photo.job.get', { id }));
    if (finalStates.includes(job.state)) return job;
    await wait(10);
  }
  throw new Error('The PhotoCraft job did not finish.');
}
const filed = async (host: Host, id: string) => readFile(host.library.locate(asset.parse(await value(host, 'asset.get', { id }))).path);

test('an edited photo is filed without its location by default and unchanged once the owner keeps location', async () => {
  const located = await locatedJpeg();
  await withEngine(() => located, async (host, source) => {
    assert.deepEqual(await value(host, 'studio.settings.get', {}), { keepLocation: false, stripMetadata: true, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' });
    const scrubbed = await exportJpeg(host, source, false);
    assert.equal(scrubbed.state, 'succeeded', scrubbed.message ?? '');
    const clean = await filed(host, scrubbed.resultAssetIds[0] ?? '');
    assert.deepEqual(locationLeaks(clean, 'jpeg'), []);
    assert.equal(clean.includes(latitudeBytes('II')) || clean.includes(Buffer.from(marks.place)), false);
    assert.ok(clean.includes(Buffer.from(marks.date)), 'the capture date stays');

    assert.deepEqual(await value(host, 'studio.settings.set', { keepLocation: true }), { keepLocation: true, stripMetadata: true, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' });
    const kept = await exportJpeg(host, source, true);
    assert.equal(kept.state, 'succeeded', kept.message ?? '');
    assert.deepEqual(await filed(host, kept.resultAssetIds[0] ?? ''), located, 'the engine output is filed byte for byte');
  });
});

test('an unreadable image is refused by Library validation', async () => {
  const located = await locatedJpeg();
  await withEngine(() => located.subarray(0, 40), async (host, source) => {
    const before = (await value(host, 'library.list', { kind: 'image' }) as { items: unknown[] }).items.length;
    const job = await exportJpeg(host, source);
    assert.equal(job.state, 'failed');
    assert.match(job.message ?? '', /This image could not be read/);
    assert.equal((await value(host, 'library.list', { kind: 'image' }) as { items: unknown[] }).items.length, before);
  });
});

test('a valid edited photo is saved with a notice when the scrubber cannot write its copy', async () => {
  const located = await locatedJpeg();
  await withEngine(() => located, async (host, source, root) => {
    await mkdir(join(root, 'work'), { recursive: true });
    await writeFile(join(root, 'work', 'filing'), '');
    const job = await exportJpeg(host, source);
    assert.equal(job.state, 'succeeded', job.message ?? '');
    assert.deepEqual(job.notices, ['Sanaa could not remove metadata from this image file. It was saved with its metadata.']);
    assert.deepEqual(await filed(host, job.resultAssetIds[0] ?? ''), located);
  });
});

test('agents read and change known settings, including local access', async () => {
  await withEngine(() => Buffer.alloc(0), async host => {
    assert.deepEqual(await ask(host, 'studio.settings.get', {}), {
      ok: true, value: { keepLocation: false, stripMetadata: true, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' },
    });
    const unknown = await call(host, 'studio.settings.set', { keepLocation: true, uploadEverything: true });
    assert.equal(!unknown.ok && unknown.code, 'invalid_input');
    assert.deepEqual(await value(host, 'studio.settings.get', {}), { keepLocation: false, stripMetadata: true, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' });
    assert.deepEqual(await ask(host, 'studio.settings.set', { stripMetadata: false }), { ok: true, value: { keepLocation: false, stripMetadata: false, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' } });
    assert.deepEqual(await value(host, 'studio.settings.set', { keepLocation: true }), { keepLocation: true, stripMetadata: false, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' });
    assert.deepEqual(await ask(host, 'studio.settings.set', { localAccess: 'locked' }), { ok: true, value: { keepLocation: true, stripMetadata: false, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'locked' } });
    const updated = { keepLocation: true, stripMetadata: false, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: false, stopOnExit: true, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'locked' };
    assert.deepEqual(await ask(host, 'studio.settings.set', { alwaysOn: false, stopOnExit: true }), { ok: true, value: updated });
    assert.deepEqual(await ask(host, 'studio.settings.get', {}), { ok: true, value: updated });
    assert.equal(host.registry.has('studio.settings.set'), true);
  });
});

test('the owner and agent see the same activity history', async () => {
  await withEngine(() => Buffer.alloc(0), async host => {
    assert.ok((await call(host, 'studio.settings.set', { keepLocation: true })).ok);
    assert.ok((await ask(host, 'studio.navigate', { route: '/library' })).ok);
    assert.ok((await call(host, 'studio.context.set', { route: '/library', selectedIds: [], visibleIds: [] })).ok);
    const tools = (rows: unknown) => (rows as { tool: string; caller: string }[]).map(row => row.tool + ':' + row.caller);
    const owner = tools(await value(host, 'activity.list', {}));
    assert.ok(owner.includes('studio.settings.set:owner'), JSON.stringify(owner));
    assert.ok(!owner.some(row => row.startsWith('studio.navigate:')), 'Moving between pages is not activity.');
    assert.ok(!owner.some(row => row.startsWith('studio.context.set:')), 'Publishing page context is not activity.');
    const seen = await ask(host, 'activity.list', {});
    assert.ok(seen.ok, JSON.stringify(seen));
    const agent = tools(seen.value);
    assert.deepEqual(agent, owner);
  });
});

test('the settings store checks every patch itself, whoever calls it', async () => {
  const queries: string[] = [];
  const store = createSettingsStore({ sql: { query: async required => { queries.push(required.text); return { rows: [], affected: 0 }; } }, now: () => 1 });
  for (const patch of [{ keepLocation: 'yes' }, { keepLocation: true, uploadEverything: true }]) {
    await assert.rejects(store.write(patch as never));
  }
  assert.deepEqual(queries, [], 'nothing invalid reaches SQLite');
  await store.write({ keepLocation: true });
  assert.equal(queries.length, 1);
});
