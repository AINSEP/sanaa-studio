import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { Refusal } from '@sanaa/contracts';
import { locationSafeCopy } from '../src/adapters/images/filing.js';
import { imageFormat, locationLeaks, removeLocation, type ImageFormat } from '../src/adapters/images/location.js';
import { scrubTiff, tiffLeaks } from '../src/adapters/images/tiff.js';
import {
  latitudeBytes, located, locatedIfds, locatedJpeg, locatedPng, locatedWebp, looping, marks, overlapping, pngChunks, tiff, webpLayout, withThumbnail,
  type Order,
} from './fixtures/exif.js';

const has = (bytes: Buffer, text: string | Buffer) => bytes.includes(typeof text === 'string' ? Buffer.from(text, 'latin1') : text);
const decodes = async (bytes: Buffer) => { assert.ok((await sharp(bytes).raw().toBuffer()).length > 0); };
const exifBlocks = (bytes: Buffer) => bytes.toString('latin1').split('Exif\0\0').length - 1;

/** Nothing that places the photo or names its maker is left; the capture date is. */
function assertClean(bytes: Buffer, order: Order = 'II') {
  for (const mark of [marks.place, marks.maker, marks.xmp, marks.iptc, marks.mpf, marks.trailer]) assert.equal(has(bytes, mark), false, mark);
  assert.equal(has(bytes, latitudeBytes(order)), false, 'latitude');
}

for (const order of ['II', 'MM'] as const) {
  test(`a ${order} EXIF block loses its GPS directory and maker note in place and keeps its length, date and orientation`, () => {
    const source = located(order);
    const before = Buffer.from(source);
    const scrubbed = scrubTiff(source);
    assert.deepEqual(source, before, 'the input buffer is never changed');
    assert.equal(scrubbed.length, source.length);
    assert.deepEqual(tiffLeaks(source).length > 0, true);
    assert.deepEqual(tiffLeaks(scrubbed), []);
    assertClean(scrubbed, order);
    assert.ok(has(scrubbed, marks.date));
  });

  test(`a ${order} JPEG keeps its pixels, ICC profile, orientation and date and drops every location carrier`, async () => {
    const source = await locatedJpeg(located(order));
    assert.ok(locationLeaks(source, 'jpeg').length >= 5);
    const cleaned = removeLocation(source, 'jpeg');
    assertClean(cleaned, order);
    assert.deepEqual(locationLeaks(cleaned, 'jpeg'), []);
    assert.ok(has(cleaned, marks.date));
    assert.equal(exifBlocks(cleaned), 1);
    const metadata = await sharp(cleaned).metadata();
    assert.equal(metadata.orientation, 6);
    assert.ok(metadata.icc && metadata.icc.length > 0, 'the ICC profile stays');
    assert.equal(cleaned.subarray(-2).toString('hex'), 'ffd9', 'nothing follows the end-of-image marker');
    await decodes(cleaned);
  });
}

test('a PNG keeps valid CRCs and an ordinary comment and loses XMP, raw EXIF text and GPS text', async () => {
  const cleaned = removeLocation(await locatedPng(), 'png');
  assertClean(cleaned);
  assert.deepEqual(locationLeaks(cleaned, 'png'), []);
  const chunks = pngChunks(cleaned);
  assert.ok(chunks.every(chunk => chunk.crcOk), 'every chunk CRC matches');
  assert.equal(chunks.filter(chunk => chunk.type === 'eXIf').length, 1);
  assert.equal(chunks.filter(chunk => ['tEXt', 'iTXt', 'zTXt'].includes(chunk.type)).length, 1);
  assert.ok(has(cleaned, 'kept comment') && has(cleaned, marks.date));
  await decodes(cleaned);
});

test('a WebP loses its XMP chunk and flag and keeps a padded EXIF chunk with a correct RIFF size', async () => {
  const source = await locatedWebp();
  assert.ok(webpLayout(source).types.includes('XMP '));
  const cleaned = removeLocation(source, 'webp');
  assertClean(cleaned);
  assert.deepEqual(locationLeaks(cleaned, 'webp'), []);
  const layout = webpLayout(cleaned);
  assert.ok(layout.sizeOk, 'RIFF size matches the file');
  assert.ok(!layout.types.includes('XMP ') && layout.types.includes('EXIF'));
  assert.equal(layout.flags & 0x04, 0, 'the XMP flag is cleared');
  assert.equal(layout.flags & 0x08, 0x08, 'the EXIF flag stays');
  assert.ok(has(cleaned, marks.date));
  await decodes(cleaned);
});

test('a thumbnail that carries its own located EXIF is zeroed and unlinked', async () => {
  const cleaned = removeLocation(await locatedJpeg(withThumbnail()), 'jpeg');
  assertClean(cleaned);
  assert.deepEqual(locationLeaks(cleaned, 'jpeg'), []);
  assert.equal(exifBlocks(cleaned), 1);
  await decodes(cleaned);
});

const unsafe: [string, () => Buffer][] = [
  ['an IFD loop', () => looping()],
  ['a GPS pointer past the end', () => tiff('II', locatedIfds('II', { gpsOffset: 0xfffff0 }))],
  ['GPS values that overlap the capture date', () => overlapping()],
  ['a big-endian GPS overlap', () => overlapping('MM')],
];
for (const [name, build] of unsafe) {
  test(`EXIF with ${name} is dropped whole, never filed as-is`, async () => {
    const source = await locatedJpeg(build());
    const cleaned = removeLocation(source, 'jpeg');
    assert.equal(exifBlocks(cleaned), 0);
    assertClean(cleaned);
    assert.deepEqual(locationLeaks(cleaned, 'jpeg'), []);
    await decodes(cleaned);
  });
}

test('truncated containers are refused rather than guessed at', async () => {
  const jpeg = await locatedJpeg();
  const png = await locatedPng();
  const webp = await locatedWebp();
  const cases: [Buffer, ImageFormat][] = [[jpeg.subarray(0, 40), 'jpeg'], [png.subarray(0, 60), 'png'], [webp.subarray(0, 30), 'webp'],
    [Buffer.concat([png.subarray(0, 8), Buffer.from([0x7f, 0xff, 0xff, 0xff]), png.subarray(12)]), 'png']];
  for (const [bytes, format] of cases) {
    assert.throws(() => removeLocation(bytes, format), (error: unknown) => error instanceof Refusal && error.code === 'invalid_input', format);
  }
});

test('mutated EXIF never escapes as a crash or a filed location', async () => {
  const source = await locatedJpeg();
  const start = source.indexOf('Exif\0\0') + 6;
  let seed = 7;
  const random = (limit: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % limit; };
  for (let round = 0; round < 400; round++) {
    const bytes = Buffer.from(source);
    for (let flip = 0; flip < 1 + random(3); flip++) bytes[start + random(located().length)] = random(256);
    let cleaned: Buffer;
    try { cleaned = removeLocation(bytes, 'jpeg'); }
    catch (error) { assert.ok(error instanceof Refusal, String(error)); continue; }
    assert.deepEqual(locationLeaks(cleaned, 'jpeg'), [], 'round ' + round);
  }
});

test('formats are recognized by signature only', async () => {
  assert.equal(imageFormat(await locatedJpeg()), 'jpeg');
  assert.equal(imageFormat(await locatedPng()), 'png');
  assert.equal(imageFormat(await locatedWebp()), 'webp');
  assert.equal(imageFormat(Buffer.from('GIF89a')), undefined);
});

test('filing scrubs a private copy, never the original, and keeps the original when asked', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-location-'));
  try {
    const path = join(root, 'edited.jpg');
    const source = await locatedJpeg();
    await writeFile(path, source);
    const directory = join(root, 'filing');
    const copy = await locationSafeCopy({ path, directory });
    assert.notEqual(copy.path, path);
    assertClean(await readFile(copy.path));
    assert.deepEqual(await readFile(path), source, 'the original is untouched');
    await copy.dispose();
    assert.deepEqual(await readdir(directory), []);
    const kept = await locationSafeCopy({ path, directory, keepLocation: true });
    assert.equal(kept.path, path);
    await writeFile(join(root, 'notes.txt'), 'not an image');
    await assert.rejects(locationSafeCopy({ path: join(root, 'notes.txt'), directory }), (error: unknown) => error instanceof Refusal && error.code === 'invalid_input');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
