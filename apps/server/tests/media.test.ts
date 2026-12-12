import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import type { Asset, JobRequest } from '@sanaa/contracts';
import sharp from 'sharp';
import { createNativeMedia } from '../src/adapters/media/engine.js';
import { createMediaFiles } from '../src/adapters/media/files.js';
import { createInstaller } from '../src/adapters/media/installer.js';

const exec = promisify(execFile);
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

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

test('the native engine processes real tiny local clips when the required tools are installed', async context => {
  const directory = await mkdtemp(resolve('.cache', 'sanaa-media-'));
  try {
    const installer = createInstaller({ path: process.env.PATH ?? '', windows: process.platform === 'win32' });
    const binaries = await installer.discover();
    if (!binaries.ffmpeg || !binaries.ffprobe) { context.skip('FFmpeg and ffprobe are unavailable.'); return; }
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
      const mime = value.request.operation === 'poster' ? 'image/png' : 'video/mp4';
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
