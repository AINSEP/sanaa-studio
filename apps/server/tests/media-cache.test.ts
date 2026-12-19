import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { exampleId } from '@sanaa/contracts';
import { createMediaCache } from '../src/adapters/media/cache.js';

test('clearing derived media skips active job files and preserves Library blobs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-cache-'));
  const directory = join(root, 'media-cache');
  const cache = createMediaCache(directory);
  const stale = join(directory, 'transcodes', 'old');
  const original = join(root, 'blobs', 'original');
  try {
    await mkdir(join(root, 'blobs'));
    await writeFile(original, 'original');
    await mkdir(stale, { recursive: true });
    await writeFile(join(stale, 'draft'), 'old');
    await cache.workspace('proxies', async job => {
      const draft = join(job, 'draft');
      await writeFile(draft, 'active');
      assert.equal((await cache.status()).totalBytes, 9);
      const cleared = await cache.clear('all');
      assert.equal(cleared.clearedBytes, 3);
      assert.deepEqual(cleared.skipped, [{ kind: 'proxies', file: basename(job) + '/draft', bytes: 6 }]);
      assert.equal(cleared.status.bytesByKind.proxies, 6);
      assert.equal(await readFile(draft, 'utf8'), 'active');
      assert.equal(await readFile(original, 'utf8'), 'original');
    });
    assert.equal((await cache.status()).totalBytes, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a cached proxy can be cleared after its reader releases it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-preview-cache-'));
  const cache = createMediaCache(root);
  try {
    await cache.workspace('proxies', async job => {
      const draft = join(job, 'draft.mp4');
      await writeFile(draft, 'preview');
      await cache.proxies.store(exampleId, draft);
    });
    assert.equal((await cache.status()).bytesByKind.proxies, 7);
    assert.equal((await cache.clear('thumbnails')).clearedBytes, 0);
    await cache.proxies.read(exampleId, async file => {
      const report = await cache.clear('proxies');
      assert.equal(report.clearedBytes, 0);
      assert.deepEqual(report.skipped, [{ kind: 'proxies', file: exampleId + '.mp4', bytes: 7 }]);
      assert.equal(await readFile(file.path, 'utf8'), 'preview');
    });
    assert.equal((await cache.clear('proxies')).clearedBytes, 7);
    await assert.rejects(cache.proxies.read(exampleId, async () => {}), { code: 'not_found' });
  } finally { await rm(root, { recursive: true, force: true }); }
});
