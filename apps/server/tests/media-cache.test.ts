import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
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
