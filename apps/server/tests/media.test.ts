import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { Refusal, type Asset, type JobRequest } from '@sanaa/contracts';
import { migrations } from '@sanaa/media-library';
import sharp from 'sharp';
import { createNativeMedia } from '../src/adapters/media/engine.js';
import { createMediaFiles } from '../src/adapters/media/files.js';
import { createInstaller } from '../src/adapters/media/installer.js';
import { createMediaProbe } from '../src/adapters/media/probe.js';
import { openDatabase } from '../src/adapters/sql/database.js';
import { mountLibrary } from '../src/composition/slices/media-library.js';

const exec = promisify(execFile);
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

const mp4Header = Buffer.from('....ftypisom');
const mp3Header = Buffer.from('ID3\x04\0\0\0\0\0\0');

async function withProbeLibrary(probeMedia: ReturnType<typeof createMediaProbe>, work: (save: (bytes: Buffer, name: string) => Promise<Asset>) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-import-probe-'));
  const db = await openDatabase({ path: ':memory:', migrations });
  const files = await createMediaFiles(root, { probeMedia });
  const { service } = mountLibrary({ sql: db.port, files, clock: Date.now });
  try {
    await work(async (bytes, name) => {
      const { uploadId } = await files.stage(bytes, { name });
      const id = randomUUID();
      await service.import({ id, uploadId, name, folderId: null });
      const stored = await service.get(id);
      assert.deepEqual(await readFile(files.locate(stored).path), bytes);
      return stored;
    });
  } finally {
    db.close();
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
}

const installer = { discover: async () => ({ ffprobe: 'ffprobe' }) };

test('media library imports persist ffprobe metadata for MP4 and MP3', async () => {
  const probeMedia = createMediaProbe(installer, async ({ args }) => {
    assert.ok(args.includes('-protocol_whitelist') && args.includes('file'));
    const bytes = await readFile(args.at(-1)!);
    const streams = bytes.equals(mp4Header) ? [
      { codec_type: 'audio', codec_name: 'aac' },
      { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30000/1001', r_frame_rate: '30/1' },
    ] : [{ codec_name: 'mp3', sample_rate: '44100', channels: 2 }];
    return JSON.stringify({ streams, format: { duration: '1.25' } });
  });
  await withProbeLibrary(probeMedia, async save => {
    assert.deepEqual((await save(mp4Header, 'clip.mp4')).probe, {
      width: 1920, height: 1080, durationMs: 1250, frameRate: 30000 / 1001, videoCodec: 'h264', audioCodec: 'aac',
    });
    assert.deepEqual((await save(mp3Header, 'sound.mp3')).probe, { durationMs: 1250, audioCodec: 'mp3', sampleRate: 44100, channels: 2 });
  });
});

test('video imports persist a probe error and keep the original when ffprobe fails or is missing', async () => {
  const failed = createMediaProbe(installer, async () => { throw new Refusal('invalid_input', 'FFmpeg could not process this clip.'); });
  const missing = createMediaProbe({ discover: async () => ({}) });
  await withProbeLibrary(failed, async save => {
    assert.deepEqual((await save(mp4Header, 'clip.mp4')).probe, { probeError: 'FFmpeg could not process this clip.' });
  });
  await withProbeLibrary(missing, async save => {
    assert.deepEqual((await save(mp4Header, 'clip.mp4')).probe, { probeError: 'ffprobe is unavailable.' });
  });
});

test('a rotated image is probed at the size the engine edits', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-probe-'));
  const files = await createMediaFiles(root);
  try {
    const path = join(root, 'rotated.jpg');
    await writeFile(path, await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#123456' } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer());
    const sealed = await files.seal(path);
    assert.deepEqual(sealed.probe, { width: 3000, height: 4000 });
  } finally {
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('the native engine processes real tiny local clips', async () => {
  const directory = await mkdtemp(resolve('.cache', 'sanaa-media-'));
  try {
    const installer = createInstaller({ path: process.env.PATH ?? '', windows: process.platform === 'win32' });
    const binaries = await installer.discover();
    assert.ok(binaries.ffmpeg && binaries.ffprobe, 'The native media suite requires FFmpeg and ffprobe on PATH.');
    const source = join(directory, 'source.mp4');
    await exec(binaries.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x48:r=12',
      '-t', '0.5', '-c:v', 'mpeg4', '-threads', '1', source], { timeout: 10_000 });
    const before = hash(await readFile(source));
    await checkOperations({ source, directory, installer });
    assert.equal(hash(await readFile(source)), before, 'The original clip is byte-for-byte unchanged.');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

async function checkOperations(input: { source: string; directory: string; installer: ReturnType<typeof createInstaller> }) {
  const sourceId = randomUUID();
  const publications: Array<{ mime: string; sourceIds: string[] }> = [];
  const engine = createNativeMedia({ directory: input.directory, installer: input.installer, library: {
    async source(id) { return { id, path: input.source }; },
    async updateProbe(_, probe) { assert.equal(probe.width, 64, 'The real probe returns dimensions.'); },
    async publish(value) {
      assert.ok((await stat(value.path)).size > 0, 'Publication receives an existing, nonempty artifact.');
      const poster = value.request.operation === 'poster';
      if (poster) assert.equal((await sharp(value.path).metadata()).format, 'png');
      const mime = poster ? 'image/png' : 'video/mp4';
      publications.push({ mime, sourceIds: value.sources });
      return { id: value.id, mime, probe: value.probe ?? {} } as Asset;
    },
  } });
  const requests: JobRequest[] = [
    { operation: 'probe', assetId: sourceId }, { operation: 'poster', assetId: sourceId, atMs: 100 },
    { operation: 'trim', assetId: sourceId, startMs: 50, endMs: 350 },
    { operation: 'concat', assetIds: [sourceId, sourceId] }, { operation: 'transcode', assetId: sourceId },
  ];
  for (const request of requests) {
    const result = await engine.run(request, { jobId: randomUUID(), signal: AbortSignal.timeout(15_000), progress: () => undefined });
    assert.ok(result.assetId, request.operation + ' resolves with an asset ID.');
  }
  assert.deepEqual(publications.map(result => result.mime), ['image/png', 'video/mp4', 'video/mp4', 'video/mp4'], 'The output combinations are web media.');
  assert.deepEqual(publications[2]?.sourceIds, [sourceId, sourceId], 'Concat preserves source order in provenance.');
}

test('sealing the same content again keeps the stored blob', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-reseal-'));
  const files = await createMediaFiles(root);
  try {
    const path = join(root, 'dot.png');
    await writeFile(path, await sharp({ create: { width: 2, height: 2, channels: 3, background: '#123456' } }).png().toBuffer());
    const first = await files.seal(path);
    const blob = join(root, 'blobs', first.blob);
    const before = await stat(blob);
    assert.deepEqual(await files.seal(path), first);
    assert.equal((await stat(blob)).ino, before.ino);
  } finally {
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
});
