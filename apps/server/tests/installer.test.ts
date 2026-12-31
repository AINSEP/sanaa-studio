import { bindVideo } from '@sanaa/video';
import { createMemoryVideo } from '@sanaa/video/testing';
import { createNativeMedia } from '../src/adapters/media/engine.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { archiveServer } from '../../../development/test-support/engines.js';
import { deferred } from '../../../development/test-support/deferred.js';
import { binaryNames, distribution, verifyDistribution } from '../src/adapters/media/distribution.js';
import { createInstaller } from '../src/adapters/media/installer.js';
import { createReleaseArchive, type ReleaseArchivePort } from '../src/adapters/media/release-archive.js';
import type { FFmpegRelease } from '../src/adapters/media/release-pin.js';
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

test('the package manifest accepts additive build metadata', () => {
  const augmented = { ...manifest, metadata: { producer: 'fixture' },
    artifacts: { [target]: { ...manifest.artifacts[target], purpose: 'FFmpeg distribution' } } };
  assert.deepEqual(distribution.parse(augmented), manifest);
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

const archiveContent = 'downloaded FFmpeg archive fixture';
const archiveUrl = 'https://github.com/AINSEP/sanaa-studio/releases/download/ffmpeg-9.1-sanaa.2/ffmpeg-9.1-sanaa.2-darwin-x64.tar.gz';
const published = { state: 'published', url: archiveUrl, sha256: digest(archiveContent) } as const;
const installedFolder = 'ffmpeg-' + target + '-' + published.sha256;

async function withDataRoot(work: (root: string) => Promise<void>) {
  const root = await mkdtemp(resolve('.cache', 'sanaa-download-'));
  try { await work(root); }
  finally { await rm(root, { recursive: true, force: true }); }
}

function downloadInstaller(root: string, archive: ReleaseArchivePort, options: { release?: FFmpegRelease; run?: RunProcess } = {}) {
  return createInstaller({ root, path: '', windows: false }, {
    roots: [], target, archive, release: options.release ?? published, run: options.run ?? runner(),
  });
}

function fakeArchive(overrides: Partial<ReleaseArchivePort> = {}): ReleaseArchivePort {
  return {
    async download({ url, archive }) {
      assert.equal(url, archiveUrl);
      await writeFile(archive, archiveContent);
    },
    async extract({ archive, destination }) {
      assert.equal(await readFile(archive, 'utf8'), archiveContent);
      const bin = join(destination, 'bin', target);
      await mkdir(bin, { recursive: true });
      await writeFile(join(destination, 'manifest.json'), JSON.stringify(manifest));
      await writeFile(join(destination, 'package.json'), JSON.stringify({ ffmpeg: { version: manifest.version } }));
      for (const name of binaryNames) await writeFile(join(bin, name), name + ' fixture', { mode: 0o700 });
    },
    ...overrides,
  };
}

test('a release without a published checksum refuses before downloading or creating files', () => withDataRoot(async root => {
  const installer = downloadInstaller(root, fakeArchive({
    async download() { assert.fail('An unpublished release was downloaded.'); },
  }), { release: { state: 'not-yet-published', url: archiveUrl } });
  assert.equal((await installer.status()).installerAvailable, false);
  await assert.rejects(installer.install(), /release is not yet published/);
  assert.deepEqual(await readdir(root), []);
}));

test('a mismatched archive checksum refuses before extraction and removes the download', () => withDataRoot(async root => {
  const installer = downloadInstaller(root, fakeArchive({
    async download({ archive }) { await writeFile(archive, 'unexpected archive bytes'); },
    async extract() { assert.fail('An archive with the wrong SHA-256 was extracted.'); },
  }));
  assert.equal((await installer.status()).installerAvailable, true);
  await assert.rejects(installer.install(), /archive did not match its pinned SHA-256/);
  assert.deepEqual(await readdir(root), []);
}));

test('the managed download refuses changed release bytes and leaves no installer state', () => withDataRoot(async root => {
  const server = await archiveServer();
  try {
    server.serve('/release.tar.gz', Buffer.from('changed release bytes'));
    const archive = createReleaseArchive({ fetcher: (_, init) => fetch(server.url('/release.tar.gz'), init) });
    const installer = downloadInstaller(root, archive);
    await assert.rejects(installer.install(), {
      code: 'unavailable', message: 'The FFmpeg archive did not match its pinned SHA-256.',
    });
    assert.deepEqual(await readdir(root), []);
    assert.deepEqual(await installer.discover(undefined, 'package'), {});
  } finally { await server.close(); }
}));

test('the installer discards a checksum-matching archive when an executable reports GPL flags', () => withDataRoot(async root => {
  const installer = downloadInstaller(root, fakeArchive(), { run: runner('--enable-gpl') });
  await assert.rejects(installer.install(), /LGPL-only/);
  assert.deepEqual(await readdir(root), []);
  assert.deepEqual(await installer.discover(undefined, 'package'), {});
}));

test('aborting a partial FFmpeg download stops installation and removes staging', () => withDataRoot(async root => {
  const abort = new AbortController();
  const reason = new Error('Owner cancelled FFmpeg install.');
  const installer = downloadInstaller(root, fakeArchive({
    async download({ archive, signal }) {
      await writeFile(archive, 'partial archive');
      abort.abort(reason);
      signal.throwIfAborted();
    },
    async extract() { assert.fail('A cancelled download was extracted.'); },
  }));
  await assert.rejects(installer.install(abort.signal), error => error === reason);
  assert.deepEqual(await readdir(root), []);
}));

test('a verified release installs to the data directory and a fresh installer discovers both binaries', () => withDataRoot(async root => {
  const ready = { ready: true, missing: [], installerAvailable: true, source: 'package', version: '9.1' };
  const launched: string[] = [];
  const run: RunProcess = request => {
    launched.push(request.args[0] + ' ' + request.command);
    return runner()(request);
  };
  const installer = downloadInstaller(root, fakeArchive(), { run });
  assert.deepEqual(await installer.install(), ready);
  assert.deepEqual(await readdir(root), [installedFolder]);
  const bin = join(root, installedFolder, 'bin', target);
  const reopened = downloadInstaller(root, fakeArchive({
    async download() { assert.fail('The verified installed release was downloaded again.'); },
  }), { run });
  assert.deepEqual(await reopened.discover(), {
    ffmpeg: join(bin, 'ffmpeg'), ffprobe: join(bin, 'ffprobe'), source: 'package', version: '9.1',
  });
  assert.deepEqual(launched.slice(-4).sort(), [
    '-buildconf ' + join(bin, 'ffmpeg'), '-buildconf ' + join(bin, 'ffprobe'),
    '-version ' + join(bin, 'ffmpeg'), '-version ' + join(bin, 'ffprobe'),
  ]);
  assert.deepEqual(await reopened.install(), ready);
}));

test('tools on PATH do not stand in for Studio\u2019s own build when one can be installed', () => withDataRoot(async root => {
  const path = join(root, 'path');
  await mkdir(path);
  for (const name of binaryNames) await writeFile(join(path, name), name + ' on PATH', { mode: 0o700 });
  const installer = createInstaller({ root, path, windows: false }, {
    roots: [], target, archive: fakeArchive(), release: published, run: runner(),
  });
  assert.equal((await installer.status()).source, 'PATH');
  assert.equal((await installer.install()).source, 'package');
  assert.equal((await installer.discover(undefined, 'package')).source, 'package');
}));

test('a failed download removes the partial archive and permits a retry', () => withDataRoot(async root => {
  const unavailable = new Error('Connection closed while downloading FFmpeg.');
  let attempts = 0;
  const installer = downloadInstaller(root, fakeArchive({
    async download({ archive }) {
      attempts += 1;
      if (attempts === 1) {
        await writeFile(archive, 'partial archive');
        throw unavailable;
      }
      await writeFile(archive, archiveContent);
    },
  }));
  await assert.rejects(installer.install(), error => error === unavailable);
  assert.deepEqual(await readdir(root), []);
  assert.equal((await installer.install()).ready, true);
  assert.deepEqual(await readdir(root), [installedFolder]);
}));

test('concurrent installs publish one verified release and clean both staging directories', () => withDataRoot(async root => {
  const both = deferred<void>();
  let downloads = 0;
  const archive = fakeArchive({
    async download(input) {
      await fakeArchive().download(input);
      downloads += 1;
      if (downloads === 2) both.resolve();
      await both.promise;
    },
  });
  const first = downloadInstaller(root, archive);
  const second = downloadInstaller(root, archive);
  const status = { ready: true, missing: [], installerAvailable: true, source: 'package', version: '9.1' };
  assert.deepEqual(await Promise.all([first.install(), second.install()]), [status, status]);
  assert.deepEqual(await readdir(root), [installedFolder]);
}));

test('status names the work the found tools cannot do', async () => fixture(async ({ root, path }) => {
  const x264: RunProcess = async request => request.args.includes('-encoders') ? ' V....D libx264 H.264' : runner()(request);
  const noMediaFoundation = (run: RunProcess): RunProcess => async request => {
    if (request.args.includes('h264_mf')) throw new Error('No Media Foundation on this system.');
    return run(request);
  };
  const status = async (dirs: string, on: string, run = x264) => {
    const { unavailable, mp4 } = await createInstaller({ path: dirs, windows: false }, { roots: [root], target: on, run }).status();
    return { unavailable, mp4 };
  };
  const all = { unavailable: undefined, mp4: undefined };
  const none = { unavailable: ['encode', 'proxy'], mp4: undefined };
  const viaComputer = { unavailable: ['proxy'], mp4: 'computer' };
  assert.deepEqual(await status(path, target), all, 'The Mac package does every kind of work.');
  assert.deepEqual(await status('', 'linux-x64'), all, 'No package exists for this target, so nothing is ready.');
  const others = ['linux-x64', 'win32-x64'];
  for (const other of others) {
    await mkdir(join(root, 'bin', other), { recursive: true });
    for (const name of binaryNames) await writeFile(join(root, 'bin', other, name), name + ' fixture', { mode: 0o700 });
  }
  const artifacts = Object.fromEntries(others.map(other => [other, manifest.artifacts[target]]));
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ ...manifest, artifacts }));
  assert.deepEqual(await status('', 'linux-x64'), none);
  assert.deepEqual(await status(path, 'linux-x64'), viaComputer);
  assert.deepEqual(await status(path, 'linux-x64', runner()), none, 'A pair with no H.264 encoder cannot make MP4.');
  const openH264: RunProcess = async request => request.args.includes('-encoders') ? ' V....D libopenh264 H.264' : runner()(request);
  assert.deepEqual(await status('', 'linux-x64', openH264), none, 'An encoder listing alone does not make the optional codec usable.');
  assert.deepEqual(await status('', 'win32-x64'), all, 'Media Foundation encodes with nothing on PATH.');
  assert.deepEqual(await status('', 'win32-x64', noMediaFoundation(x264)), none);
  assert.deepEqual(await status(path, 'win32-x64', noMediaFoundation(x264)), viaComputer);
}));

test('the Linux codec preference persists and an invalid binary cannot reach FFmpeg', t => fixture(async ({ root, path }) => {
  const linux = 'linux-x64';
  const adapterFlags = '--enable-libopenh264 --disable-decoder=libopenh264';
  const bin = join(root, 'bin', linux);
  await mkdir(bin, { recursive: true });
  for (const name of binaryNames) await writeFile(join(bin, name), name + ' fixture', { mode: 0o700 });
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ ...manifest, artifacts: {
    [linux]: { ...manifest.artifacts[target], configure: configure + ' ' + adapterFlags, optionalOpenH264: true },
  } }));
  const data = join(root, 'data');
  const create = () => createInstaller({ root: data, path: '', windows: false }, { roots: [root], target: linux, run: runner(adapterFlags) });
  assert.deepEqual((await create().status()).openh264, { enabled: true, installed: false, usable: false, message: undefined });
  // This bzip2 response decompresses to "other file", which cannot match the Cisco pin.
  const bytes = Uint8Array.from(Buffer.from('QlpoOTFBWSZTWRGkN90AAAORgEAAA2SUACAAIgDaQgyYgXY0EPxdyRThQkBGkN90', 'base64'));
  t.mock.method(globalThis, 'fetch', async () => new Response(bytes));
  const failed = await create().install();
  assert.equal(failed.ready, true);
  assert.ok(failed.openh264);
  assert.match(failed.openh264.message ?? '', /SHA-256/);
  assert.equal(failed.openh264.installed, false);
  assert.equal((await create().setOpenH264(false)).openh264?.enabled, false);
  assert.equal((await create().status()).openh264?.enabled, false);
  await writeFile(join(data, 'openh264', 'libopenh264.so.8'), 'wrong binary');
  const status = await create().setOpenH264(true);
  assert.equal(status.ready, true);
  assert.ok(status.openh264);
  assert.equal(status.openh264.enabled, true);
  assert.equal(status.openh264.installed, false);
  assert.match(status.openh264.message ?? '', /SHA-256/);
  assert.equal((await create().discover()).openh264Library, undefined);
  const pathOnly = createInstaller({ root: data, path, windows: false }, { roots: [], target: linux, run: runner() });
  assert.equal((await pathOnly.status()).openh264, undefined);
  await assert.rejects(pathOnly.setOpenH264(false), { code: 'unavailable' });
}));

test('video status resolves a Library source and only the verified executable on request', async () => fixture(async ({ root, bin, path }) => {
  const installer = createInstaller({ path, windows: false }, { roots: [root], target, run: runner() });
  const assetId = '00000000-0000-4000-8000-000000000001';
  const media = createNativeMedia({ installer, directory: root, library: {
    source: async id => ({ id, path: join(root, id) }),
    updateProbe: async () => undefined, publish: async () => assert.fail('Unexpected publication'),
  } });
  const host = await bindVideo({ media, jobs: createMemoryVideo(), clock: Date.now, report: error => { throw error; } });
  try {
    const tool = host.tools.find(item => item.id === 'media.ffmpeg.status')!;
    const status = (input: object) => tool.execute(input, { caller: 'agent' });
    assert.deepEqual(await status({}), await installer.status());
    assert.deepEqual(await status({ assetId }), { ...await installer.status(), inputPath: join(root, assetId), ffmpegPath: join(bin, 'ffmpeg') });
    await writeFile(join(bin, 'ffprobe'), 'tampered');
    assert.deepEqual(await status({ assetId }), { ...await installer.status(), inputPath: join(root, assetId) });
  } finally { await host.service.close(); }
}));
