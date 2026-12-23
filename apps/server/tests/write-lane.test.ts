import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setImmediate as nextTurn, setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { defineTool } from '@sanaa/contracts';
import { bindVideo } from '@sanaa/video';
import { deferred } from '../../../development/test-support/deferred.js';
import { fixtureCatalog } from '../../../features/fonts/testing/index.js';
import { createMemoryVideo, fakeMedia } from '../../../features/video/testing/index.js';
import { createApprovals } from '../src/approvals.js';
import { compose } from '../src/composition/index.js';
import { createErrors } from '../src/errors.js';
import { createDispatcher } from '../src/tool-operations.js';

const abel = { family: { key: 'abel', name: 'Abel', license: 'OFL-1.1' as const },
  files: [{ name: 'Abel-Regular.ttf', bytes: new Uint8Array(1) }], notice: { name: 'OFL.txt' as const, bytes: new Uint8Array(1) } };

test('a font download in progress holds up no other write, and shutdown waits for it', () => withSlowFonts(async ({ studio, started, release }) => {
  const install = studio.dispatcher.call({ id: 'fonts.install', input: { id: randomUUID(), key: 'abel' } }, 'owner');
  await started;
  const example = studio.registry.get('canvas.document.create')!.example as object;
  const scene = await unblocked(studio.dispatcher.call({ id: 'canvas.document.create', input: { ...example, id: randomUUID() } }, 'owner'));
  assert.ok(scene !== 'blocked' && scene.ok, 'A canvas write finishes while the download is still running.');
  const drained = studio.dispatcher.idle().then(() => true);
  assert.equal(await Promise.race([drained, nextTurn(false)]), false, 'Closing waits for the install.');
  release();
  await drained;
  await install;
}));

test('a font install cancelled during its download saves nothing', () => withSlowFonts(async ({ studio, started, release }) => {
  const cancel = new AbortController();
  const install = studio.dispatcher.call({ id: 'fonts.install', input: { id: randomUUID(), key: 'abel' } }, 'owner', { signal: cancel.signal });
  await started;
  cancel.abort();
  release();
  assert.equal((await install).ok, false);
  const list = await studio.dispatcher.call({ id: 'fonts.list', input: {} }, 'owner');
  assert.ok(list.ok);
  assert.deepEqual((list.value as { items: unknown[] }).items, []);
}));

test('an FFmpeg download in progress holds up no other write', async () => {
  const started = deferred<void>();
  const finish = deferred<void>();
  const video = await bindVideo({ jobs: createMemoryVideo(), clock: Date.now, report: () => '', media: { ...fakeMedia,
    install: async () => { started.resolve(); await finish.promise; return fakeMedia.status(); } } });
  const write = defineTool({ id: 'fixture.write', description: 'Write something.', input: z.strictObject({}), example: {},
    risk: 'write', run: () => ({ written: true }) });
  const dispatcher = createDispatcher({ registry: new Map([...video.tools, write].map(tool => [tool.id, tool])), errors: createErrors(),
    approvals: createApprovals(() => Date.now()), audit: async () => undefined });
  const install = dispatcher.call({ id: 'media.ffmpeg.install', input: {} }, 'owner');
  await started.promise;
  try {
    assert.deepEqual(await unblocked(dispatcher.call({ id: write.id, input: {} }, 'owner')), { ok: true, value: { written: true } });
  } finally {
    finish.resolve();
    await install;
  }
});

/** Fails, rather than hangs, when a write is still waiting behind a download. */
async function unblocked<T>(work: Promise<T>) {
  const stop = new AbortController();
  try { return await Promise.race([work, delay(5_000, 'blocked' as const, { signal: stop.signal })]); } finally { stop.abort(); }
}

type Studio = Awaited<ReturnType<typeof compose>>;
type SlowFonts = { studio: Studio; started: Promise<void>; release(): void };

/** A composed Studio whose font download waits until the test releases it, as a slow network would. */
async function withSlowFonts(work: (fonts: SlowFonts) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-write-lane-'));
  const started = deferred<void>();
  const finish = deferred<void>();
  const fixtures = fixtureCatalog([abel]);
  const studio = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false,
    fontCatalog: { ...fixtures, download: async key => { started.resolve(); await finish.promise; return fixtures.download(key); } } });
  try { await work({ studio, started: started.promise, release: () => finish.resolve() }); } finally {
    finish.resolve();
    await studio.close();
    await rm(root, { recursive: true, force: true });
  }
}
