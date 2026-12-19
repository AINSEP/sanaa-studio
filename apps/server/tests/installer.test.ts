import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { binaryNames, distribution, verifyDistribution } from '../src/adapters/media/distribution.js';
import { createInstaller } from '../src/adapters/media/installer.js';
import type { RunProcess } from '../src/adapters/media/process.js';

const target = 'darwin-x64';
const configure = './configure --disable-gpl --disable-nonfree --enable-videotoolbox';
const digest = (bytes: string) => createHash('sha256').update(bytes).digest('hex');
const manifest = { version: '9.1', license: 'LGPL', artifacts: {
  [target]: { ffmpeg: digest('ffmpeg fixture'), ffprobe: digest('ffprobe fixture'), configure },
} };

test('the package manifest requires an LGPL release, target-specific SHA-256 digests and a configure line', () => {
  assert.deepEqual(distribution.parse(manifest), manifest);
  for (const artifact of [{ ffmpeg: 'bad' }, { ffprobe: undefined }, { configure: 'unknown' }]) {
    assert.equal(distribution.safeParse({ ...manifest, artifacts: { [target]: { ...manifest.artifacts[target], ...artifact } } }).success, false);
  }
  assert.equal(distribution.safeParse({ ...manifest, license: 'GPL' }).success, false);
  assert.equal(distribution.safeParse({ ...manifest, version: 'snapshot' }).success, false);
});

async function fixture(work: (paths: { root: string; bin: string; path: string }) => Promise<void>) {
  const root = await mkdtemp(resolve('.cache', 'sanaa-install-'));
  const bin = join(root, 'bin', target), path = join(root, 'path');
  try {
    await mkdir(bin, { recursive: true });
    await mkdir(path);
    await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
    await writeFile(join(root, 'package.json'), JSON.stringify({ ffmpeg: { version: manifest.version } }));
    for (const name of binaryNames) {
      await writeFile(join(bin, name), name + ' fixture', { mode: 0o700 });
      await writeFile(join(path, name), name + ' on PATH', { mode: 0o700 });
    }
    await work({ root, bin, path });
  } finally { await rm(root, { force: true, recursive: true }); }
}

const runner = (extra = ''): RunProcess => async ({ command, args }) =>
  args[0] === '-buildconf' ? 'configuration:\n' + configure + ' ' + extra : (command.endsWith('ffprobe') ? 'ffprobe' : 'ffmpeg') + ' version 9.1';

test('a checksum mismatch prevents launching either binary and does not shadow PATH', async () => fixture(async ({ root, bin, path }) => {
  await writeFile(join(bin, 'ffprobe'), 'tampered', { mode: 0o700 });
  const never: RunProcess = async () => { assert.fail('Unverified FFmpeg was executed.'); };
  await assert.rejects(verifyDistribution({ root, target, windows: false, run: never, signal: AbortSignal.timeout(5000) }), /checksum/);
  const installer = createInstaller({ path, windows: false }, { roots: [root], target, run: runner() });
  assert.deepEqual(await installer.discover(), { ffmpeg: join(path, 'ffmpeg'), ffprobe: join(path, 'ffprobe'), source: 'PATH' });
  const status = await installer.status();
  assert.equal(status.version, '9.1');
  assert.equal(status.installerAvailable, false);
}));

test('a checksum-matching pair with a GPL, nonfree or version3 buildconf is refused', async () => fixture(async ({ root }) => {
  for (const flag of ['--enable-gpl', '--enable-nonfree', '--enable-version3', '--enable-gpl=yes']) {
    await assert.rejects(verifyDistribution({
      root, target, windows: false, run: runner(flag), signal: AbortSignal.timeout(5000),
    }), /LGPL-only/);
  }
  const bad = createInstaller({ path: './relative-only', windows: false }, { roots: [root], target, run: runner('--enable-gpl') });
  assert.equal((await bad.status()).ready, false);
  await assert.rejects(bad.install(), /No verified FFmpeg package/);
}));

test('discovery and install prefer the verified package when PATH also has both tools', async () => fixture(async ({ root, bin, path }) => {
  const installer = createInstaller({ path, windows: false }, { roots: [root], target, run: runner() });
  assert.deepEqual(await installer.discover(), { ffmpeg: join(bin, 'ffmpeg'), ffprobe: join(bin, 'ffprobe'), version: '9.1', source: 'package' });
  assert.deepEqual(await installer.discover(undefined, 'PATH'), { ffmpeg: join(path, 'ffmpeg'), ffprobe: join(path, 'ffprobe'), source: 'PATH' });
  assert.deepEqual(await installer.install(), { ready: true, missing: [], installerAvailable: true, source: 'package', version: '9.1' });
}));
