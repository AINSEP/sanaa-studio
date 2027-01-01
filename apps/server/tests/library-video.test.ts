import { mountVideo } from '../src/composition/slices/video.js';
import { migrations as videoMigrations } from '@sanaa/video';
import { fakeMedia } from '@sanaa/video/testing';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { migrations } from '@sanaa/media-library';
import { testDatabase } from '../../../development/test-support/sql.js';
import { libraryVideo } from '../src/composition/bridges/library-video.js';
import { mountLibrary } from '../src/composition/slices/media-library.js';

type Files = Parameters<typeof libraryVideo>[0]['files'];
const sealed = (mime: string) => ({ blob: 'a'.repeat(64), mime, bytes: 1, probe: {} });
const clock = () => 1;

async function bridge(videoMime: string) {
  const db = await testDatabase([...migrations, ...videoMigrations]);
  // Only sealing is used; the Library rows are real.
  const files = {
    sealRender: async () => sealed(videoMime), sealSidecar: async () => sealed('application/x-subrip'),
    locate: () => ({ path: '', mime: '', bytes: 0 }),
  } as unknown as Files;
  const library = mountLibrary({ sql: db.port, files, clock });
  return { db, library, media: libraryVideo({ library, files, clock }) };
}

const render = (id: string) => ({ id, path: 'result.mp4', sidecar: 'captions.srt', sources: [],
  request: { operation: 'render' as const, plan: {} as never } });

test('a render whose job ID already names a Library item is saved under its own ID', async () => {
  const { db, library, media } = await bridge('video/mp4');
  try {
    const id = randomUUID();
    await library.service.derived({ id, name: 'earlier.mp4', ...sealed('video/mp4'), mime: 'video/mp4', provenance: null });
    const asset = await media.publish(render(id));
    assert.notEqual(asset.id, id);
    assert.equal((await library.service.get(id)).name, 'earlier.mp4', 'The earlier item is untouched.');
    assert.equal((await library.service.get(asset.id)).name, 'render.mp4');
  } finally { db.close(); }
});

test('a render that cannot be saved leaves no captions behind', async () => {
  const { db, library, media } = await bridge('not/a-media-type');
  try {
    await assert.rejects(media.publish(render(randomUUID())));
    assert.deepEqual(await library.repos.assets.list(), [], 'Neither output is recorded.');
  } finally { db.close(); }
});

test('a probe update reaches the stored Library asset', async () => {
  const { db, library, media } = await bridge('video/mp4');
  try {
    const { id } = await media.publish(render(randomUUID()));
    await media.updateProbe(id, { durationMs: 4321 });
    const stored = await library.repos.assets.get(id);
    assert.equal(stored?.probe.durationMs, 4321);
    assert.equal(stored?.name, 'render.mp4', 'Only the probe changes.');
  } finally { db.close(); }
});

test('renders are named after the project and numbered when the name is taken; a given name is kept', async () => {
  const { db, library, media } = await bridge('video/mp4');
  const named = async (plan: { title?: string; fileName?: string }) => {
    const input = { ...render(randomUUID()), request: { operation: 'render' as const, plan: plan as never } };
    return (await library.service.get((await media.publish(input)).id)).name;
  };
  try {
    assert.equal(await named({ title: 'Teaser v1.2' }), 'Teaser v1.2-render.mp4');
    assert.equal(await named({ title: 'Teaser v1.2' }), 'Teaser v1.2-render-2.mp4');
    assert.equal(await named({ title: 'Teaser v1.2', fileName: 'Final cut' }), 'Final cut.mp4');
    assert.equal(await named({ title: 'Teaser v1.2', fileName: 'Final cut.mp4' }), 'Final cut.mp4');
    const names = (await library.repos.assets.list()).map(asset => asset.name);
    assert.ok(names.includes('Teaser v1.2-render.srt') && names.includes('Teaser v1.2-render-2.srt'));
    assert.equal(await library.repos.freeName('Deck.deckcraft', new Set(['Deck.deckcraft'])), 'Deck-2.deckcraft');
  } finally { db.close(); }
});

test('a rejected success write rolls back the video and captions', async () => {
  const { db, library, media } = await bridge('video/mp4');
  try {
    const id = randomUUID();
    const job = { id, request: { operation: 'transcode' as const, assetId: randomUUID() } };
    const { service } = await mountVideo({ sql: db.port, clock, report: () => 'incident',
      media: { ...fakeMedia, async run(_, input, options) {
        options?.committing();
        const asset = await media.publish({ ...render(id), stage: input.stage });
        return { assetId: asset.id };
      } } });
    await db.port.query({ text: `CREATE TRIGGER reject_success BEFORE UPDATE ON video_jobs
      WHEN json_extract(new.payload, '$.state') = 'succeeded' BEGIN SELECT RAISE(ABORT, 'reject'); END`, args: [] });
    await service.start(job);
    while (['queued', 'running'].includes((await service.get(id)).state)) await new Promise(resolve => setImmediate(resolve));
    await service.close();
    assert.equal((await service.get(id)).state, 'failed');
    assert.deepEqual(await library.repos.assets.list(), []);
  } finally { db.close(); }
});
