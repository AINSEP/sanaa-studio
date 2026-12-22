import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { compose } from '../src/composition/index.js';

type Shown = { content: { type: string; mimeType: string; data: string }[] };

test('asset.look shows Library images and SVG as PNG without saving anything, and explains other kinds', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-look-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules: [] });
  try {
    const call = (id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
    const add = async (bytes: Buffer, name: string) => {
      const { uploadId } = await host.files.stage(bytes, { name });
      const id = randomUUID();
      const result = await call('asset.import', { id, uploadId, name, folderId: null });
      assert.ok(result.ok, JSON.stringify(result));
      return id;
    };
    const look = async (input: unknown) => {
      const result = await call('asset.look', input);
      assert.ok(result.ok, JSON.stringify(result));
      const [image] = (result.value as Shown).content;
      assert.equal(image?.mimeType, 'image/png');
      return sharp(Buffer.from(image!.data, 'base64'));
    };
    const size = async (input: unknown) => { const { width, height, format } = await (await look(input)).metadata(); return { width, height, format }; };
    const clear = { create: { width: 400, height: 200, channels: 4 as const, background: { r: 255, g: 0, b: 0, alpha: 0 } } };
    const picture = await add(await sharp(clear).png().toBuffer(), 'clear.png');
    assert.deepEqual(await size({ id: picture }), { width: 400, height: 200, format: 'png' }, 'Never enlarged.');
    assert.deepEqual(await size({ id: picture, maxSize: 100 }), { width: 100, height: 50, format: 'png' });
    assert.equal((await (await look({ id: picture })).raw().toBuffer())[3], 0, 'Transparency is kept.');
    const turned = await add(await sharp(clear).jpeg().withMetadata({ orientation: 6 }).toBuffer(), 'turned.jpg');
    assert.deepEqual(await size({ id: turned }), { width: 200, height: 400, format: 'png' });
    const svg = await add(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><script>x()</script><rect width="80" height="40" fill="#00ff00"/></svg>'), 'mark.svg');
    assert.deepEqual(await size({ id: svg }), { width: 80, height: 40, format: 'png' });
    const huge = await add(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20000" height="20000"/>'), 'huge.svg');
    const counts = await call('library.counts', {});

    assert.match(JSON.stringify(await call('asset.look', { id: huge })), /invalid_input.*too many pixels/);
    await look({ id: picture });
    assert.deepEqual(await call('library.counts', {}), counts, 'Looking saves nothing.');
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
});
