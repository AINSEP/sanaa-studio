import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createInstaller } from '../src/adapters/media/installer.js';

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
test('installation publishes only a complete checksum-matching pair', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-install-'));
  try {
    const ffmpeg = Buffer.from('fixture encoder');
    const ffprobe = Buffer.from('fixture probe');
    const manifest = { version: '9.0.0', license: 'LGPL', ffmpeg: digest(ffmpeg), ffprobe: digest(ffprobe) } as const;
    const required = { root, path: './relative-only', windows: false };
    const bad = createInstaller(required, { source: { manifest, async download() { return ffmpeg; } } });
    await assert.rejects(bad.install(), /checksum/, 'A bad second digest prevents either download from becoming active.');
    assert.deepEqual((await bad.status()).missing, ['ffmpeg', 'ffprobe'], 'No partial install remains.');
    const good = createInstaller(required, { source: { manifest, async download(name) { return name === 'ffmpeg' ? ffmpeg : ffprobe; } } });
    assert.equal((await good.install()).ready, true, 'Both binaries are discoverable after the atomic install.');
    assert.deepEqual(await readFile(join(root, 'verified-ffmpeg', 'ffprobe')), ffprobe, 'The provisioned bytes match the pinned artifact.');
    assert.equal((await good.install()).ready, true, 'Retry is idempotent.');
  } finally { await rm(root, { force: true, recursive: true }); }
});
