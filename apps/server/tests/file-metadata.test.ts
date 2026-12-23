import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { crc32 } from 'node:zlib';
import { createPrivateMetadata } from '../src/adapters/craft/metadata.js';
import { cleanPptx } from '../src/adapters/media/pptx-metadata.js';
import { cleanPsd } from '../src/adapters/media/psd-metadata.js';
import { createVideoCleaner } from '../src/adapters/media/video-metadata.js';

const u16 = (value: number) => { const out = Buffer.alloc(2); out.writeUInt16BE(value); return out; };
const u32 = (value: number) => { const out = Buffer.alloc(4); out.writeUInt32BE(value); return out; };
const block = (bytes: Buffer) => Buffer.concat([u32(bytes.length), bytes]);
const resource = (id: number, data: string) => Buffer.concat([Buffer.from('8BIM'), u16(id), u16(0), block(Buffer.from(data)), Buffer.alloc(data.length % 2)]);
const psd = (resources: Buffer[]) => Buffer.concat([Buffer.from('8BPS'), u16(1), Buffer.alloc(6), u16(3), u32(1), u32(1), u16(8), u16(3),
  block(Buffer.alloc(0)), block(Buffer.concat(resources)), block(Buffer.alloc(0)), u16(0), Buffer.from([1, 2, 3])]);

/** A ZIP with stored members, the shape a presentation has. */
function zip(files: Record<string, string>) {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(data.length, 18); header.writeUInt32LE(data.length, 22); header.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(data.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(header, Buffer.from(name), data);
    central.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(Buffer.concat(central).length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

async function folder<T>(work: (directory: string) => Promise<T>) {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-metadata-'));
  try { return await work(directory); }
  finally { await rm(directory, { recursive: true, force: true }); }
}

test('a PSD is filed without its caption, IPTC, EXIF and XMP resources, and otherwise unchanged', () => folder(async directory => {
  const path = join(directory, 'art.psd');
  await writeFile(path, psd([resource(1005, 'res'), resource(1028, 'iptc-owner'), resource(1060, '<xmp/>'), resource(1039, 'icc'), resource(1058, 'exif!')]));
  const filed = await createPrivateMetadata({ psd: cleanPsd })({ path, directory, stripMetadata: true });
  assert.equal(filed.notice, undefined);
  assert.deepEqual(await readFile(filed.path), psd([resource(1005, 'res'), resource(1039, 'icc')]));
  await filed.dispose();
}));

test('a PPTX is filed with empty document properties and every other member as it was', () => folder(async directory => {
  const path = join(directory, 'deck.pptx');
  const files = { '[Content_Types].xml': '<Types/>', 'ppt/presentation.xml': '<p:presentation/>',
    'docProps/core.xml': '<dc:creator>Private Person</dc:creator>', 'docProps/app.xml': '<Company>Private Ltd</Company>' };
  await writeFile(path, zip(files));
  const filed = await createPrivateMetadata({ pptx: cleanPptx })({ path, directory, stripMetadata: true });
  assert.equal(filed.notice, undefined);
  const bytes = await readFile(filed.path);
  assert.ok(!bytes.includes('Private'));
  assert.ok(bytes.includes('<p:presentation/>') && bytes.includes('core-properties'));
  // The rewritten archive opens in an ordinary ZIP reader, with good checksums.
  await promisify(execFile)('unzip', ['-t', filed.path]);
  await filed.dispose();
}));

test('a file the cleaner cannot rewrite is still filed, with the notice', () => folder(async directory => {
  const path = join(directory, 'cut.psd');
  await writeFile(path, '8BPS');
  const filed = await createPrivateMetadata({ psd: cleanPsd })({ path, directory, stripMetadata: true });
  assert.equal(filed.path, path);
  assert.match(filed.notice ?? '', /could not remove metadata from this project file/);
}));

test('a video is filed from an FFmpeg stream copy that leaves its tags behind', () => folder(async directory => {
  // Stands in for FFmpeg: keep the arguments and write an MP4 header as the cleaned copy.
  const ffmpeg = join(directory, 'ffmpeg');
  await writeFile(ffmpeg, '#!/bin/sh\nfor last; do :; done\nprintf "%s " "$@" > "$0.args"\nprintf "\\000\\000\\000\\030ftypisom" > "$last"\n', { mode: 0o700 });
  const path = join(directory, 'clip.mp4');
  await writeFile(path, Buffer.from('\0\0\0\x18ftypisom\0\0\x02\0owner-tag', 'latin1'));
  const video = createVideoCleaner({ discover: async () => ({ ffmpeg }) as never });
  const filed = await createPrivateMetadata({ video })({ path, directory, stripMetadata: true });
  assert.equal(filed.notice, undefined);
  assert.ok(!(await readFile(filed.path)).includes('owner-tag'));
  const args = await readFile(ffmpeg + '.args', 'utf8');
  assert.match(args, /-map 0:V .*-c copy -map_metadata -1 -map_metadata:s -1 -map_chapters -1 .*-f mp4 /);
  await filed.dispose();
}));
