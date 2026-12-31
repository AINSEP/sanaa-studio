import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, readdir, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { asset, maxDocumentBytes, maxImageBytes, maxMediaBytes } from '@sanaa/contracts';
import { pngBytes } from '@sanaa/photocraft/testing';
import { createPrivateMetadata } from '../src/adapters/craft/metadata.js';
import { cleanSvg } from '../src/adapters/filing/svg.js';
import { locationSafeCopy } from '../src/adapters/images/filing.js';
import { createMediaFiles } from '../src/adapters/media/files.js';
import { mimeType } from '../src/adapters/media/signatures.js';
import { locatedJpeg } from './fixtures/exif.js';

const pdf = Buffer.from('%PDF-1.7\n');
const project = Buffer.from('{"format":"vectorcraft","version":4,"document":{}}');
const svg = Buffer.from('<?xml version="1.0"?><!-- comment --><svg width="17" height="19" xmlns="http://www.w3.org/2000/svg"/>');

const signatures = [
  ['image/png', pngBytes(2, 3)], ['image/jpeg', Buffer.from('ffd8ff', 'hex')], ['image/webp', Buffer.from('RIFF....WEBP')],
  ['video/mp4', Buffer.from('....ftypisom')], ['video/quicktime', Buffer.from('....ftypqt  ')], ['video/webm', Buffer.from('1a45dfa3', 'hex')],
  ['audio/wav', Buffer.from('RIFF....WAVE')], ['audio/mpeg', Buffer.from('ID3\x04\0\0\0\0\0\0')], ['audio/aac', Buffer.from('fff15080', 'hex')],
  ['audio/flac', Buffer.from('fLaC')], ['audio/ogg', Buffer.from('OggS' + '\0'.repeat(23) + 'OpusHead')], ['audio/mp4', Buffer.from('....ftypM4A ....')], ['audio/aiff', Buffer.from('FORM....AIFF')],
  ['image/svg+xml', svg], ['application/pdf', pdf], ['application/x-craft-project', project],
] as const;

async function withDirectory(work: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-filing-'));
  try { await work(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test('sniffs every supported upload MIME and refuses unknown files', () => {
  for (const [mime, header] of signatures) assert.equal(mimeType(header), mime);
  assert.equal(mimeType(Buffer.from('fffb9064', 'hex')), 'audio/mpeg', 'MP3 also comes without ID3');
  assert.throws(() => mimeType(Buffer.from('not a project'), 'fake.vectorcraft'), { code: 'invalid_input' });
  assert.throws(() => mimeType(Buffer.from('PK\x03\x04' + '\0'.repeat(40)), 'fake.pcraft'), { code: 'invalid_input' });
});

test('project import retains the MIME, original extension and engine', () => withDirectory(async directory => {
  const files = await createMediaFiles(directory);
  const name = 'Drawing.vectorcraft';
  try {
    const { uploadId } = await files.stage(project, { name });
    const imported = await files.accept(uploadId);
    assert.deepEqual(imported.provenance, {
      sourceIds: [], operation: 'asset.import', params: { engine: 'vectorcraft', originalExtension: '.vectorcraft' },
    });
    const stored = asset.parse({ id: uploadId, name, folderId: null, trashedAt: null, createdAt: 1, ...imported });
    assert.equal(stored.mime, 'application/x-craft-project');
    assert.deepEqual(await readFile(files.locate(stored).path), project);
  } finally { await files.close(); }
}));

test('raster and document limits apply to streaming uploads and filing', () => withDirectory(async directory => {
  const files = await createMediaFiles(directory);
  const pngPath = join(directory, 'large.png');
  const pdfPath = join(directory, 'large.pdf');
  const filing = createPrivateMetadata({});
  const writeSparse = async (path: string, prefix: Buffer, bytes: number) => { await writeFile(path, prefix); await truncate(path, bytes); };
  try {
    await writeSparse(pngPath, pngBytes(2, 3), maxImageBytes + 1024 ** 2);
    await writeSparse(pdfPath, pdf, maxImageBytes + 1024 ** 2);
    await assert.rejects(files.seal(pngPath), { code: 'invalid_input', message: /256 MiB/ });
    await assert.rejects(filing({ path: pngPath, directory, keepLocation: true, stripMetadata: false }), { code: 'invalid_input', message: /256 MiB/ });
    await assert.rejects(files.stage(upload(pngBytes(2, 3), 257)), { code: 'invalid_input', message: /256 MiB/ });
    await assert.rejects(files.stage(upload(pngBytes(2, 3), 257), { declaredBytes: NaN }), { code: 'invalid_input', message: /256 MiB/ });
    const { uploadId } = await files.stage(upload(pdf, 257));
    assert.equal((await files.accept(uploadId)).bytes, 257 * 1024 ** 2);
    assert.equal((await filing({ path: pdfPath, directory, stripMetadata: false })).path, pdfPath);
    await truncate(pdfPath, maxDocumentBytes + 1024 ** 2);
    await assert.rejects(files.seal(pdfPath), { code: 'invalid_input', message: /2048 MiB/ });
    await assert.rejects(filing({ path: pdfPath, directory, stripMetadata: true }), { code: 'invalid_input', message: /2048 MiB/ });
  } finally { await files.close(); }
}));

test('the Library stops a declared oversized video at its signature and clears staging', () => withDirectory(async directory => {
  const files = await createMediaFiles(directory);
  async function* video() {
    const signature = Buffer.alloc(1024 ** 2);
    signature.write('....ftypisom');
    yield signature;
    assert.fail('The rest of the declared oversized video was read');
  }
  try {
    await assert.rejects(files.stage(video(), { declaredBytes: maxMediaBytes + 1 }), { code: 'invalid_input', message: /2 GiB/ });
    assert.deepEqual(await readdir(join(directory, 'uploads')), []);
  } finally { await files.close(); }
}));

test('a video far past the old 64 MiB limit goes in and out without the memory growing with it', () => withDirectory(async directory => {
  const files = await createMediaFiles(directory);
  try {
    const before = process.memoryUsage().rss;
    let peak = before;
    const sample = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 5);
    const { uploadId } = await files.stage(upload(Buffer.from('0000ftypisom'), 600));
    const stored = await files.accept(uploadId);
    let read = 0;
    for await (const chunk of createReadStream(files.locate(asset.parse({ id: uploadId, name: 'clip.mp4', folderId: null, trashedAt: null,
      createdAt: 1, ...stored })).path)) read += chunk.length;
    clearInterval(sample);
    assert.equal(stored.bytes, 600 * 1024 ** 2);
    assert.equal(read, stored.bytes);
    assert.ok(peak - before < 300 * 1024 ** 2, 'Memory grew by ' + Math.round((peak - before) / 1024 ** 2) + ' MiB for a 600 MiB file.');
  } finally { await files.close(); }
}));

async function* upload(prefix: Buffer, mib: number) {
  const chunk = Buffer.alloc(1024 ** 2);
  prefix.copy(chunk);
  yield chunk;
  const rest = Buffer.alloc(1024 ** 2);
  for (let index = 1; index < mib; index++) yield rest;
}

test('raster location handling is byte-identical with either metadata preference', () => withDirectory(async directory => {
  const path = join(directory, 'photo.jpg');
  await writeFile(path, await locatedJpeg());
  const filing = createPrivateMetadata({});
  for (const keepLocation of [false, true]) {
    const reference = await locationSafeCopy({ path, directory, keepLocation });
    const actual = await filing({ path, directory, keepLocation, stripMetadata: !keepLocation });
    assert.equal(actual.notice, undefined);
    assert.deepEqual(await readFile(actual.path), await readFile(reference.path));
    await Promise.all([actual.dispose(), reference.dispose()]);
  }
}));

test('filing refuses links and missing files with a typed error', () => withDirectory(async directory => {
  const path = join(directory, 'original.pdf');
  const link = join(directory, 'link.pdf');
  await writeFile(path, pdf);
  await symlink(path, link);
  const filing = createPrivateMetadata({});
  for (const input of [link, join(directory, 'missing.pdf')]) {
    await assert.rejects(filing({ path: input, directory, stripMetadata: false }), { code: 'invalid_input', message: /regular file/ });
  }
}));

test('cleaned PDFs are disposable and failures fall back to the original with a notice', () => withDirectory(async directory => {
  const path = join(directory, 'original.pdf');
  await writeFile(path, pdf);
  const good = createPrivateMetadata({ pdf: async ({ output }) => { await writeFile(output, Buffer.concat([pdf, Buffer.from('clean')])); return output; } });
  const cleaned = await good({ path, directory, stripMetadata: true });
  assert.notEqual(cleaned.path, path);
  assert.equal(cleaned.notice, undefined);
  await cleaned.dispose();
  await assert.rejects(access(cleaned.path, constants.F_OK), { code: 'ENOENT' });
  const broken = createPrivateMetadata({ pdf: async () => { throw new Error('cleaner unavailable'); } });
  const fallback = await broken({ path, directory, stripMetadata: true });
  assert.equal(fallback.path, path);
  assert.match(fallback.notice ?? '', /could not remove metadata from this document/);
  assert.equal((await broken({ path, directory, stripMetadata: false })).notice, undefined);
}));

test('the SVG cleaner removes scripts, handlers, private metadata and external hrefs', () => withDirectory(async directory => {
  const path = join(directory, 'original.svg');
  await writeFile(path, '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="start()"><metadata>private</metadata><script/><g onclick="start()"><image href="remote.svg"/><use xlink:href="#tile"/><image href="data:image/png;base64,AA=="/></g></svg>');
  const filed = await createPrivateMetadata({ svg: cleanSvg })({ path, directory, stripMetadata: true });
  try {
    assert.equal(filed.notice, undefined);
    const text = await readFile(filed.path, 'utf8');
    assert.doesNotMatch(text, /<script|onload=|onclick=|private|remote\.svg/);
    assert.match(text, /xlink:href="#tile"/);
    assert.match(text, /href="data:image\/png;base64,AA=="/);
  } finally { await filed.dispose(); }
}));

test('an AVIF photo is an image and a HEIC photo is refused by name, not saved as a video', () => {
  const box = (...brands: string[]) => {
    const bytes = Buffer.from('\0\0\0\0ftyp' + brands[0] + '\0\0\0\0' + brands.slice(1).join(''), 'latin1');
    bytes.writeUInt32BE(bytes.length, 0);
    return bytes;
  };
  assert.equal(mimeType(box('avif', 'mif1', 'miaf')), 'image/avif');
  assert.equal(mimeType(box('mif1', 'avif', 'miaf')), 'image/avif');
  assert.equal(mimeType(box('mif1', ...Array<string>(16).fill('miaf'), 'avif')), 'image/avif');
  const outside = box('mif1', 'miaf', 'avif');
  outside.writeUInt32BE(20, 0);
  assert.throws(() => mimeType(outside), { code: 'invalid_input', message: /HEIC/ });
  for (const header of [box('heic', 'mif1', 'heic'), box('mif1', 'mif1', 'heic')]) {
    assert.throws(() => mimeType(header), { code: 'invalid_input', message: /HEIC/ });
  }
  assert.equal(mimeType(box('isom', 'mp41')), 'video/mp4');
  assert.equal(mimeType(box('M4V ', 'M4V ', 'M4A ', 'mp42')), 'video/mp4');
});

/** An ID3v2.4 tag whose body is `size` zero bytes, followed by `audio`. */
function tagged(size: number, audio = Buffer.alloc(0), header = [4, 0, 0]) {
  const length = [21, 14, 7, 0].map(shift => (size >> shift) & 127);
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([...header, ...length]), Buffer.alloc(size), audio]);
}

const frame = Buffer.from('fffb9064', 'hex');

test('an ID3 tag counts as audio only with a valid header and audio, or nothing, behind it', () => {
  assert.equal(mimeType(tagged(20, frame)), 'audio/mpeg');
  assert.equal(mimeType(tagged(20, Buffer.concat([Buffer.alloc(300), frame]))), 'audio/mpeg', 'padding past the tag');
  assert.equal(mimeType(tagged(20, tagged(5, frame))), 'audio/mpeg', 'two tags');
  assert.equal(mimeType(tagged(20, Buffer.from('fff15080', 'hex'))), 'audio/aac');
  assert.equal(mimeType(tagged(20, Buffer.from('fLaC\0\0\0\x22', 'latin1'))), 'audio/flac');
  assert.equal(mimeType(tagged(200_000).subarray(0, 64 * 1024)), 'audio/mpeg', 'cover art larger than the read');
  assert.equal(mimeType(tagged(64 * 1024 - 12, Buffer.from([0, 0]))), 'audio/mpeg', 'the read stops in the padding');
  for (const bytes of [
    tagged(20, Buffer.from('not audio at all')),
    tagged(20, Buffer.alloc(40)),
    tagged(0, frame, [9, 0, 0]),
    tagged(0, frame, [4, 0xff, 0]),
    tagged(0, frame, [4, 0, 1]),
    Buffer.from('ID3\x04\0\0\0\0\0\x80', 'latin1'),
    Buffer.from('ID3 is a music tag format.'),
  ]) assert.throws(() => mimeType(bytes), { code: 'invalid_input' }, bytes.toString('hex'));
});

/** MPEG-1 layer III at 128 kbit/s and 44.1 kHz: 417 bytes a frame. */
const mp3Frames = (count: number) => Buffer.concat(Array.from({ length: count }, () => Buffer.concat([frame, Buffer.alloc(413, 0x55)])));
const aacFrames = Buffer.concat(Array.from({ length: 2 }, () => Buffer.concat([Buffer.from('fff150800400fc', 'hex'), Buffer.alloc(25, 0x55)])));

test('a tagged file with junk or a wrong tag size is still the audio it holds', () => {
  const junk = Buffer.from('left over by a tagger');
  assert.equal(mimeType(tagged(20, Buffer.concat([junk, mp3Frames(2)]))), 'audio/mpeg', 'junk, or a tag size too small');
  assert.equal(mimeType(tagged(20, Buffer.concat([junk, aacFrames]))), 'audio/aac');
  const chance = Buffer.from('fff150800400fc78', 'hex');
  assert.equal(mimeType(tagged(20, Buffer.concat([chance, mp3Frames(2)]))), 'audio/mpeg', 'a lone sync in junk does not name the file');
  assert.equal(mimeType(tagged(20, Buffer.concat([junk, frame]))), 'audio/mpeg', 'a last frame');
  assert.equal(mimeType(tagged(20, Buffer.concat([junk, Buffer.from('fLaC')]))), 'audio/flac');
  const long = tagged(120, mp3Frames(3));
  // The tag states 120 bytes and holds 20, so its stated end is inside the first frame.
  assert.equal(mimeType(Buffer.concat([long.subarray(0, 30), long.subarray(130)])), 'audio/mpeg', 'a tag size too large');
});

test('a tagged file with no frame is refused only when it was read whole', () => {
  const noise = tagged(20, Buffer.alloc(64 * 1024, 'x'));
  assert.equal(mimeType(noise.subarray(0, 64 * 1024)), 'audio/mpeg');
  assert.throws(() => mimeType(noise.subarray(0, 1024)), { code: 'invalid_input' });
});

test('more than twelve uploads can be staged at once', () => withDirectory(async directory => {
  const files = await createMediaFiles(directory);
  try {
    const staged = await Promise.all(Array.from({ length: 30 }, () => files.stage(pngBytes(2, 3))));
    assert.equal(new Set(staged.map(upload => upload.uploadId)).size, 30);
  } finally { await files.close(); }
}));
