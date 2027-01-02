import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mkdtemp, open, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { exampleId } from '@sanaa/contracts';
import { createDiskFontStorage } from '@sanaa/font-engines';
import { createMediaFiles } from '../src/adapters/media/files.js';
import { pngBytes } from '@sanaa/photocraft/testing';

const visible = async (folder: string) => (await readdir(folder)).filter(name => !name.startsWith('.'));

async function folder(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-durable-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('a media file is on disk before it gets its name in the Library', async t => {
  const root = await folder(t);
  const files = await createMediaFiles(root);
  t.after(() => files.close());
  const source = join(root, 'still.png');
  await writeFile(source, pngBytes(4, 4));
  const named: string[][] = [];
  const sync = fs.fsync;
  t.mock.method(fs, 'fsync', (...[descriptor, done]: Parameters<typeof fs.fsync>) => {
    named.push(fs.readdirSync(join(root, 'blobs')).filter(name => !name.startsWith('.')));
    sync(descriptor, done);
  });
  const { blob } = await files.seal(source);
  assert.deepEqual(named, [[]]);
  assert.deepEqual(await visible(join(root, 'blobs')), [blob]);
});

test('the files of a font are on disk before the font is installed', async t => {
  const root = await folder(t);
  const probe = await open(join(root, 'probe'), 'w');
  const handle = Object.getPrototypeOf(probe) as { sync(): Promise<void> };
  const fonts = join(root, 'fonts');
  const installed: string[][] = [];
  const sync = handle.sync;
  t.mock.method(handle, 'sync', async function (this: unknown) {
    installed.push(await visible(fonts));
    return sync.call(this as never);
  });
  const file = (name: string) => ({ name, bytes: new TextEncoder().encode(name) });
  await createDiskFontStorage(fonts).save({ id: exampleId, files: [file('400-normal.ttf'), file('LICENSE.txt')] });
  await probe.close();
  assert.deepEqual(installed, [[], []]);
  assert.deepEqual(await visible(fonts), [exampleId]);
});
