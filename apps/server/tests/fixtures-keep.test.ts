import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

type File = { name: string; sha256: string };
type Manifest = { files: File[]; skipped: string[] };
type Keep = { keptFixtures(root: string, platform: string): Promise<File[]>; withKept(manifest: Manifest, kept: File[]): Manifest };

test('regenerating fixtures off macOS keeps the files only macOS can make', async t => {
  const { keptFixtures, withKept } = await import(new URL('../../../development/fixtures/keep.mjs', import.meta.url).href) as Keep;
  const root = await mkdtemp(join(tmpdir(), 'sanaa-fixtures-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const entry = async (name: string, body: string) => {
    await writeFile(join(root, name), body);
    return { name, sha256: createHash('sha256').update(body).digest('hex') };
  };
  const files = [await entry('clip.mp4', 'h264'), await entry('speech.wav', 'voice'), await entry('still.png', 'pixels')];
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ files, skipped: [] }));
  assert.deepEqual(await keptFixtures(root, 'darwin'), [], 'macOS rebuilds everything.');
  const kept = await keptFixtures(root, 'linux');
  assert.deepEqual(kept.map(file => file.name), ['clip.mp4', 'speech.wav']);
  const merged = withKept({ files: [{ name: 'clip.mp4', sha256: 'new' }], skipped: ['no voice'] }, kept);
  assert.deepEqual(merged, { files: kept, skipped: [] });
  await writeFile(join(root, 'clip.mp4'), 'changed');
  assert.deepEqual((await keptFixtures(root, 'linux')).map(file => file.name), ['speech.wav']);
});
