import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { psdPreview } from '../src/adapters/media/psd-preview.js';

const u16 = (value: number) => { const out = Buffer.alloc(2); out.writeUInt16BE(value); return out; };
const u32 = (value: number) => { const out = Buffer.alloc(4); out.writeUInt32BE(value); return out; };
const block = (bytes: Buffer) => Buffer.concat([u32(bytes.length), bytes]);
const size = { width: 40, height: 20 };

type Parts = { depth?: number; resources?: Buffer; image: Buffer };
function psd({ depth = 8, resources = Buffer.alloc(0), image }: Parts) {
  return Buffer.concat([Buffer.from('8BPS'), u16(1), Buffer.alloc(6), u16(3), u32(size.height), u32(size.width), u16(depth), u16(3),
    block(Buffer.alloc(0)), block(resources), block(Buffer.alloc(0)), image]);
}
/** A red flattened image, stored plainly or as PackBits (one run per row). */
const red = [255, 0, 0];
const raw = Buffer.concat([u16(0), ...red.map(value => Buffer.alloc(size.width * size.height, value))]);
const rows = red.flatMap(value => Array.from({ length: size.height }, () => Buffer.from([257 - size.width, value])));
const packed = Buffer.concat([u16(1), ...rows.map(row => u16(row.length)), ...rows]);

async function preview(bytes: Buffer) {
  const folder = await mkdtemp(join(tmpdir(), 'sanaa-psd-'));
  try {
    const path = join(folder, 'art.psd');
    await writeFile(path, bytes);
    return await psdPreview(path);
  } finally { await rm(folder, { recursive: true, force: true }); }
}
async function colour(picture: Buffer) {
  const { data, info } = await sharp(picture).raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, red: data[0]! > 240 && data[1]! < 15 && data[2]! < 15 };
}

test('a PSD without a thumbnail shows its flattened image, raw or PackBits', async () => {
  for (const image of [raw, packed]) {
    assert.deepEqual(await colour((await preview(psd({ image })))!), { ...size, red: true });
  }
});

test('the thumbnail a PSD keeps is its preview, ahead of the flattened image', async () => {
  const jpeg = await sharp({ create: { width: 8, height: 4, channels: 3, background: '#00ff00' } }).jpeg().toBuffer();
  const thumbnail = Buffer.concat([u32(1), Buffer.alloc(24), jpeg]);
  // Another resource comes first, with an odd size that is padded to even.
  const resource = (id: number, data: Buffer) => Buffer.concat([Buffer.from('8BIM'), u16(id), u16(0), block(data), Buffer.alloc(data.length % 2)]);
  const resources = Buffer.concat([resource(1005, Buffer.alloc(3)), resource(1036, thumbnail)]);
  assert.deepEqual(await preview(psd({ resources, image: raw })), jpeg);
});

test('a PSD with no usable picture, or a cut one, has no preview', async () => {
  assert.equal(await preview(psd({ depth: 16, image: raw })), undefined);
  assert.equal(await preview(psd({ image: raw.subarray(0, 100) })), undefined);
  assert.equal(await preview(Buffer.from('8BPS')), undefined);
});
