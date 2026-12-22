import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const load = async <T>(script: string) => await import(new URL('../scripts/' + script, import.meta.url).href) as T;

test('staging starts from an empty directory', async context => {
  const { freshDirectory } = await load<{ freshDirectory(path: string): Promise<void> }>('fresh-directory.mjs');
  const root = await mkdtemp(join(tmpdir(), 'sanaa-staging-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'stale-chunk.js'), 'old');
  await freshDirectory(root);
  assert.deepEqual(await readdir(root), []);
});
