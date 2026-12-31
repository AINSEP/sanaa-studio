import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { Refusal } from '@sanaa/contracts';
import { locationSafeCopy } from '../src/adapters/images/filing.js';
import { imageFormat, locationLeaks, removeLocation, type ImageFormat } from '../src/adapters/images/location.js';
import { scrubTiff, tiffLeaks } from '../src/adapters/images/tiff.js';
import {
  animatedWebp, exifSegment, latitudeBytes, located, locatedIfds, locatedJpeg, locatedPng, locatedWebp, looping, marks, overlapping, pngChunk,
  pngChunks, riffChunk, riffWebp, segment, tiff, tiffVariants, vp8x, webpChunks, webpLayout, withThumbnail, type Order,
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

test('a PNG keeps valid CRCs and its EXIF and loses every text chunk', async () => {
  const cleaned = removeLocation(await locatedPng(), 'png');
  assertClean(cleaned);
  assert.deepEqual(locationLeaks(cleaned, 'png'), []);
  const chunks = pngChunks(cleaned);
  assert.ok(chunks.every(chunk => chunk.crcOk), 'every chunk CRC matches');
  assert.equal(chunks.filter(chunk => chunk.type === 'eXIf').length, 1);
  assert.equal(chunks.filter(chunk => ['tEXt', 'iTXt', 'zTXt'].includes(chunk.type)).length, 0);
  assert.ok(!has(cleaned, 'kept comment') && has(cleaned, marks.date));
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

for (const strips of [false, true]) {
  test(`a ${strips ? 'strip' : 'pointer'} thumbnail that carries its own located EXIF is zeroed and unlinked`, async () => {
    const cleaned = removeLocation(await locatedJpeg(withThumbnail('II', strips)), 'jpeg');
    assertClean(cleaned);
    assert.deepEqual(locationLeaks(cleaned, 'jpeg'), []);
    assert.equal(exifBlocks(cleaned), 1);
    await decodes(cleaned);
  });
}

const unsafe: [string, () => Buffer][] = [
  ['an Exif pointer that loops back to IFD0', () => tiffVariants.exifLoop()],
  ['a duplicate tag', () => tiffVariants.duplicate()],
  ['a big-endian duplicate tag', () => tiffVariants.duplicate('MM')],
  ['a directory inside the TIFF header', () => tiffVariants.lowOffset()],
  ['a kept value written over a directory', () => tiffVariants.valueOnTable()],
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

const hidden: [string, (order: Order) => Buffer][] = [
  ['an IFD0 that links back to itself', looping],
  ['a GPS pointer past the end', order => tiff(order, locatedIfds(order, { gpsOffset: 0xfffff0 }))],
  ['GPS values that overlap the capture date', overlapping],
  ['a GPS directory chained as IFD1', tiffVariants.chainedGps],
  ['the place name in unreferenced slack space', tiffVariants.slack],
  ['GeoTIFF, DNG, description and serial-number tags', tiffVariants.extraTags],
];
for (const [name, build] of hidden) {
  for (const order of ['II', 'MM'] as const) {
    test(`${order} EXIF with ${name} keeps only allowlisted tags and zeroes everything else`, () => {
      const source = build(order);
      assert.ok(tiffLeaks(source).length > 0, 'the verifier sees the hidden data');
      const scrubbed = scrubTiff(source);
      assert.deepEqual(tiffLeaks(scrubbed), []);
      assertClean(scrubbed, order);
      assert.equal(has(scrubbed, 'slack') || has(scrubbed, 'serial') || has(scrubbed, 'geo:') || has(scrubbed, 'dng:'), false);
      assert.ok(has(scrubbed, marks.date));
    });
  }
}

const secret = 'SECRET-PLACE-Lyon';
/** A JPEG from sharp with `extra` segments right after SOI, or `tail` spliced in just before EOI. */
async function jpegWith(extra: Buffer[], tail: Buffer[] = []) {
  const base = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#3366aa' } }).withIccProfile('srgb').jpeg().toBuffer();
  return Buffer.concat([base.subarray(0, 2), ...extra, base.subarray(2, -2), ...tail, base.subarray(-2)]);
}

test('a JPEG keeps only decoding segments, JFIF, ICC, Adobe and EXIF, and drops JFXX, other APPn and comments', async () => {
  const carriers = [segment(0xe0, Buffer.from('JFXX\0' + secret, 'latin1')), segment(0xe3, Buffer.from(secret, 'latin1')),
    segment(0xeb, Buffer.from('JP\0' + secret, 'latin1')), segment(0xef, Buffer.from(secret, 'latin1')), segment(0xfe, Buffer.from(secret, 'latin1')),
    segment(0xee, Buffer.from('NotAdobe' + secret, 'latin1')), segment(0xe2, Buffer.from('MPF\0' + secret, 'latin1'))];
  const source = await jpegWith([...carriers, exifSegment(located())]);
  assert.ok(locationLeaks(source, 'jpeg').length >= carriers.length);
  const cleaned = removeLocation(source, 'jpeg');
  assert.equal(has(cleaned, secret), false);
  assert.deepEqual(locationLeaks(cleaned, 'jpeg'), []);
  assert.equal(exifBlocks(cleaned), 1);
  assert.ok((await sharp(cleaned).metadata()).icc, 'the ICC profile stays');
  await decodes(cleaned);
});

test('a JPEG comment after the scan is dropped and stray bytes between segments are refused', async () => {
  const comment = removeLocation(await jpegWith([], [segment(0xfe, Buffer.from(secret, 'latin1'))]), 'jpeg');
  assert.equal(has(comment, secret), false);
  await decodes(comment);
  const stray = await jpegWith([], [segment(0xfe, Buffer.from('x', 'latin1')), Buffer.from(secret, 'latin1')]);
  assert.throws(() => removeLocation(stray, 'jpeg'), (error: unknown) => error instanceof Refusal && error.code === 'invalid_input');
});

test('JPEG restart and TEM markers outside a scan are refused', async () => {
  for (const code of [0xd0, 0xd7, 0x01]) {
    const bytes = await jpegWith([Buffer.from([0xff, code])]);
    assert.throws(() => removeLocation(bytes, 'jpeg'), (error: unknown) => error instanceof Refusal, code.toString(16));
  }
});

test('a PNG drops compressed text, private chunks and unknown ancillary chunks', async () => {
  const base = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#aa6633' } }).png().toBuffer();
  const extra = [pngChunk('zTXt', Buffer.concat([Buffer.from('Comment\0\0', 'latin1'), Buffer.from(secret)])), pngChunk('iTXt', Buffer.from('Note' + secret, 'latin1')),
    pngChunk('gpSL', Buffer.from(secret)), pngChunk('caBX', Buffer.from(secret)), pngChunk('tIME', Buffer.alloc(7))];
  const cleaned = removeLocation(Buffer.concat([base.subarray(0, 33), ...extra, base.subarray(33)]), 'png');
  assert.equal(has(cleaned, secret), false);
  assert.deepEqual(locationLeaks(cleaned, 'png'), []);
  const types = pngChunks(cleaned).map(chunk => chunk.type);
  assert.deepEqual(types.filter(type => ['zTXt', 'iTXt', 'gpSL', 'caBX', 'tIME'].includes(type)), []);
  assert.deepEqual(types, pngChunks(base).map(chunk => chunk.type), 'the image chunks stay as they were');
  await decodes(cleaned);
});

test('a WebP drops unknown chunks and keeps only image data inside animation frames, with sizes fixed', async () => {
  const still = await locatedWebp();
  const chunks = webpChunks(still);
  const extended = riffWebp([chunks[0]!, riffChunk('SECR', Buffer.from(secret)), ...chunks.slice(1)]);
  const cleaned = removeLocation(extended, 'webp');
  assert.equal(has(cleaned, secret), false);
  assert.deepEqual(locationLeaks(cleaned, 'webp'), []);
  const animated = await animatedWebp([riffChunk('XMP ', Buffer.from(secret)), riffChunk('SECR', Buffer.from(secret + '!'))]);
  assert.ok(locationLeaks(animated, 'webp').length >= 2);
  const frames = removeLocation(animated, 'webp');
  assert.equal(has(frames, secret), false);
  assert.deepEqual(locationLeaks(frames, 'webp'), []);
  const layout = webpLayout(frames);
  assert.ok(layout.sizeOk);
  assert.deepEqual(layout.types, ['VP8X', 'ANIM', 'ANMF']);
  await decodes(frames);
});

test('a WebP whose VP8X chunk is not a 10-byte first chunk is refused, never patched', async () => {
  const image = webpChunks(await locatedWebp()).slice(1).filter(chunk => chunk.toString('latin1', 0, 4).startsWith('VP8'));
  for (const bytes of [riffWebp([riffChunk('VP8X', Buffer.alloc(0)), ...image]), riffWebp([riffChunk('VP8X', Buffer.alloc(4)), ...image]),
    riffWebp([...image, riffChunk('VP8X', vp8x(0x0c))])]) {
    assert.throws(() => removeLocation(bytes, 'webp'), (error: unknown) => error instanceof Refusal && error.code === 'invalid_input');
  }
});

test('containers with too many segments, chunks or EXIF blocks are refused', async () => {
  const exif = exifSegment(located());
  const cases: [Buffer, ImageFormat][] = [
    [await jpegWith(Array.from({ length: 9 }, () => exif)), 'jpeg'],
    [await jpegWith(Array.from({ length: 16_400 }, () => segment(0xfe, Buffer.alloc(0)))), 'jpeg'],
  ];
  const png = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#aa6633' } }).png().toBuffer();
  cases.push([Buffer.concat([png.subarray(0, 33), ...Array.from({ length: 16_400 }, () => pngChunk('zzZz', Buffer.alloc(0))), png.subarray(33)]), 'png']);
  cases.push([Buffer.concat([png.subarray(0, 33), ...Array.from({ length: 9 }, () => pngChunk('eXIf', located())), png.subarray(33)]), 'png']);
  const webp = webpChunks(await locatedWebp());
  cases.push([riffWebp([...webp, ...Array.from({ length: 16_400 }, () => riffChunk('zzZz', Buffer.alloc(0)))]), 'webp']);
  for (const [bytes, format] of cases) {
    assert.throws(() => removeLocation(bytes, format), (error: unknown) => error instanceof Refusal && error.code === 'invalid_input', format);
  }
});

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

test('generated bypass inputs never leave a leak the verifier can see after scrubbing', async () => {
  let seed = 11;
  const random = (limit: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % limit; };
  const pick = <T,>(items: readonly T[]) => items[random(items.length)]!;
  const text = (round: number) => Buffer.from(secret + '-' + round, 'latin1');
  const tiffs = [located, looping, overlapping, tiffVariants.slack, tiffVariants.duplicate, tiffVariants.chainedGps, tiffVariants.extraTags,
    tiffVariants.exifLoop, tiffVariants.valueOnTable, (order: Order) => withThumbnail(order, true)];
  const anyTiff = () => pick(tiffs)(pick(['II', 'MM'] as const));
  const jpegPiece = (round: number) => pick([
    () => segment(0xe0 + random(16), Buffer.concat([Buffer.from(pick(['JFXX\0', 'MPF\0', 'XMP', '']), 'latin1'), text(round)])),
    () => segment(0xfe, text(round)),
    () => exifSegment(anyTiff()),
  ])();
  const pngPiece = (round: number) => pick([
    () => pngChunk(pick(['tEXt', 'zTXt', 'iTXt', 'gpSL', 'caBX', 'prVt', 'tIME', 'sTER']), text(round)),
    () => pngChunk('eXIf', anyTiff()),
  ])();
  const webpPiece = (round: number) => pick([
    () => riffChunk(pick(['XMP ', 'SECR', 'iTXt', 'MUXA']), text(round)),
    () => riffChunk('EXIF', anyTiff()),
  ])();
  const sources = { jpeg: await jpegWith([]), png: await sharp({ create: { width: 8, height: 6, channels: 3, background: '#aa6633' } }).png().toBuffer(),
    webp: webpChunks(await locatedWebp()).filter(chunk => !chunk.toString('latin1', 0, 4).match(/EXIF|XMP /)) };
  const inputs = {
    jpeg: (pieces: Buffer[]) => Buffer.concat([sources.jpeg.subarray(0, 2), ...pieces, sources.jpeg.subarray(2)]),
    png: (pieces: Buffer[]) => Buffer.concat([sources.png.subarray(0, 33), ...pieces, sources.png.subarray(33)]),
    webp: (pieces: Buffer[]) => riffWebp([sources.webp[0]!, ...pieces, ...sources.webp.slice(1)]),
    anmf: (pieces: Buffer[]) => animatedWebp(pieces),
  };
  const makers = { jpeg: jpegPiece, png: pngPiece, webp: webpPiece, anmf: webpPiece };
  for (let round = 0; round < 400; round++) {
    const format = pick(['jpeg', 'png', 'webp', 'anmf'] as const);
    const bytes = await inputs[format](Array.from({ length: 1 + random(4) }, () => makers[format](round)));
    const kind = format === 'anmf' ? 'webp' : format;
    let cleaned: Buffer;
    try { cleaned = removeLocation(bytes, kind); }
    catch (error) { assert.ok(error instanceof Refusal, String(error)); continue; }
    assert.deepEqual(locationLeaks(cleaned, kind), [], 'round ' + round + ' ' + format);
    assert.equal(has(cleaned, text(round)), false, 'round ' + round + ' ' + format);
    assertClean(cleaned, 'II');
    assertClean(cleaned, 'MM');
  }
});

test('formats are recognized by signature only', async () => {
  assert.equal(imageFormat(await locatedJpeg()), 'jpeg');
  assert.equal(imageFormat(await locatedPng()), 'png');
  assert.equal(imageFormat(await locatedWebp()), 'webp');
  assert.equal(imageFormat(Buffer.from('GIF89a')), 'gif');
  assert.equal(imageFormat(Buffer.from('GIF87a')), 'gif');
  assert.equal(imageFormat(Buffer.from('ffd8', 'hex')), 'jpeg');
  assert.equal(imageFormat(Buffer.from('89504e470d0a1a', 'hex')), undefined);
  assert.equal(imageFormat(Buffer.from('RIFF....WAVE')), undefined);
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

test('filing refuses links, missing files and folders as invalid input, never as a crash', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-location-'));
  try {
    const real = join(root, 'edited.jpg');
    await writeFile(real, await locatedJpeg());
    await symlink(real, join(root, 'link.jpg'));
    await mkdir(join(root, 'folder.jpg'));
    for (const name of ['link.jpg', 'missing.jpg', 'folder.jpg']) {
      await assert.rejects(locationSafeCopy({ path: join(root, name), directory: join(root, 'filing') }),
        (error: unknown) => error instanceof Refusal && error.code === 'invalid_input', name);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
