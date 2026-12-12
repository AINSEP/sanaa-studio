import assert from 'node:assert/strict';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { asset, maxDocumentBytes, maxMediaBytes } from '@sanaa/contracts';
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

test('64 MiB raster/video and 256 MiB document limits apply to streaming uploads and filing', () => withDirectory(async directory => {
  const files = await createMediaFiles(directory);
  const pngPath = join(directory, 'large.png');
  const pdfPath = join(directory, 'large.pdf');
  const filing = createPrivateMetadata({});
  const writeSparse = async (path: string, prefix: Buffer, bytes: number) => { await writeFile(path, prefix); await truncate(path, bytes); };
  try {
    await writeSparse(pngPath, pngBytes(2, 3), maxMediaBytes + 1024 ** 2);
    await writeSparse(pdfPath, pdf, maxMediaBytes + 1024 ** 2);
    await assert.rejects(files.seal(pngPath), { code: 'invalid_input', message: /64 MiB/ });
    await assert.rejects(filing({ path: pngPath, directory, keepLocation: true, stripMetadata: false }), { code: 'invalid_input', message: /64 MiB/ });
    await assert.rejects(files.stage(upload(pngBytes(2, 3), 65)), { code: 'invalid_input', message: /64 MiB/ });
    const { uploadId } = await files.stage(upload(pdf, 65));
    assert.equal((await files.accept(uploadId)).bytes, 65 * 1024 ** 2);
    assert.equal((await filing({ path: pdfPath, directory, stripMetadata: false })).path, pdfPath);
    await truncate(pdfPath, maxDocumentBytes + 1024 ** 2);
    await assert.rejects(files.seal(pdfPath), { code: 'invalid_input', message: /256 MiB/ });
    await assert.rejects(filing({ path: pdfPath, directory, stripMetadata: true }), { code: 'invalid_input', message: /256 MiB/ });
    await assert.rejects(files.stage(upload(pdf, 257)), { code: 'invalid_input', message: /256 MiB/ });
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
