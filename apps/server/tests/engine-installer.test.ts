import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { Refusal, type CraftRelease, type EngineProgress } from '@sanaa/contracts';
import { archiveServer, artifactFor, goodEntries, loopback, loopbackFetch, probe, program, type ArchiveServer } from '../../../development/test-support/engines.js';
import { zipArchive, type ZipEntry } from '../../../development/test-support/zip.js';
import { unconfined } from '../src/adapters/craft/sandbox.js';
import { createEngineInstaller, replace, type InstallerOptions } from '../src/adapters/engines/installer.js';

const testInstaller = (root: string, options: Partial<InstallerOptions> = {}) => createEngineInstaller({
  root, confinement: { sandbox: unconfined() }, platform: 'linux-x64', allowUrl: loopback, fetch: loopbackFetch, timeouts: { connectMs: 2000, idleMs: 2000 }, freeSpace: async () => 2 ** 40, ...options,
});

async function withServer(work: (context: { server: ArchiveServer; root: string }) => Promise<void>) {
  const server = await archiveServer();
  const root = await mkdtemp(join(tmpdir(), 'sanaa-engines-'));
  try { await work({ server, root }); }
  finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
}
const engineFolder = (root: string) => join(root, 'engines', probe.id, probe.version);
const exists = (path: string) => stat(path).then(() => true, () => false);
type Watch = { signal?: AbortSignal; progress?(value: EngineProgress): void };
const run = (installer: ReturnType<typeof testInstaller>, artifact: CraftRelease, watch: Watch = {}) =>
  installer.install({ artifact, signal: watch.signal ?? new AbortController().signal, progress: value => { watch.progress?.(value); } });
/** Leftover downloads are cleaned up: the staging folder holds nothing once an install ends. */
async function assertClean(root: string) {
  const staging = join(root, 'engines', '.staging');
  assert.deepEqual(await exists(staging) ? await readdir(staging) : [], []);
  assert.equal(await exists(engineFolder(root)), false, 'Nothing is placed where Sanaa looks for the engine.');
}
async function refused(work: Promise<unknown>, code: string, message: RegExp) {
  await assert.rejects(work, error => error instanceof Refusal && error.code === code && message.test(error.message));
}

test('an engine is downloaded through a redirect, checked, unpacked flat with safe modes, replaced and removed', { skip: process.platform === 'win32' }, () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  server.route('/latest', (_, res) => { res.writeHead(302, { location: '/engine.zip' }).end(); });
  const artifact = artifactFor(server, body, { path: '/latest' });
  const installer = testInstaller(root);
  assert.equal(installer.present(artifact), false);
  const phases: string[] = [];
  await run(installer, artifact, { progress: value => { if (phases.at(-1) !== value.phase) phases.push(value.phase); } });
  assert.deepEqual(phases, ['downloading', 'verifying', 'unpacking', 'checking', 'done']);
  const folder = engineFolder(root);
  assert.equal(installer.present(artifact), true);
  assert.equal((await stat(join(folder, probe.executable))).mode & 0o777, 0o755, 'Only the program is executable.');
  assert.equal((await stat(join(folder, 'NOTICE'))).mode & 0o777, 0o644, 'Zip permissions are ignored.');
  assert.equal((await stat(join(folder, 'licenses', 'OFL.txt'))).mode & 0o777, 0o644);
  await writeFile(join(folder, 'stale'), 'old');
  await run(installer, artifact);
  assert.equal(await exists(join(folder, 'stale')), false, 'A reinstall replaces the whole folder.');
  assert.deepEqual(await readdir(join(root, 'engines', '.staging')), []);
  await installer.remove(artifact);
  assert.equal(installer.present(artifact), false);
  assert.equal(await exists(join(root, 'engines', probe.id)), false);
  await installer.remove(artifact);
}));

type TarEntry = { name: string; data?: string; type?: string; link?: string };

function tarRecord({ name, data = '', type = '0', link = '' }: TarEntry) {
  const body = Buffer.from(data);
  const header = Buffer.alloc(512);
  header.write(name, 0, 100);
  header.write('0000644', 100);
  header.write(body.length.toString(8).padStart(11, '0'), 124);
  header.fill(32, 148, 156);
  header.write(type, 156);
  header.write(link, 157, 100);
  header.write('ustar', 257);
  const checksum = header.reduce((sum, byte) => sum + byte, 0);
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148);
  return Buffer.concat([header, body, Buffer.alloc((512 - body.length % 512) % 512)]);
}

const tarExecutable = 'bin/' + probe.executable;
const tarPath = '/engine.tar.gz';

function serveTar(server: ArchiveServer, extra: TarEntry[] = [], sha256?: string): CraftRelease {
  const entries = [{ name: probe.root + '/', type: '5' }, { name: probe.root + '/' + tarExecutable, data: program() }, ...extra];
  const body = gzipSync(Buffer.concat([...entries.map(tarRecord), Buffer.alloc(1024)]));
  server.serve(tarPath, body);
  const artifact = artifactFor(server, body, { path: tarPath, sha256 });
  const build = artifact.artifacts['linux-x64'];
  assert.ok(build);
  return { ...artifact, artifacts: { 'linux-x64': { ...build, executable: tarExecutable } } };
}

test('a verified tar.gz installs its nested executable with execute permissions', { skip: process.platform === 'win32' }, () => withServer(async ({ server, root }) => {
  const name = probe.root + '/licenses/' + 'a'.repeat(100) + '.txt';
  const artifact = serveTar(server, [
    { name: '././@LongLink', type: 'L', data: name + '\0' },
    { name: name.slice(0, 100), data: 'notice' },
  ]);
  const installer = testInstaller(root, { confinement: { sandbox: unconfined() } });
  await run(installer, artifact);
  assert.equal(installer.present(artifact), true);
  assert.equal((await stat(join(engineFolder(root), tarExecutable))).mode & 0o777, 0o755);
  assert.equal(await readFile(join(engineFolder(root), name.slice(probe.root.length + 1)), 'utf8'), 'notice');
}));

const unsafeTar: TarEntry[] = [
  { name: probe.root + '/../escaped', data: 'unsafe' },
  { name: '/escaped', data: 'unsafe' },
  { name: probe.root + '/link', type: '2', link: '../../escaped' },
  { name: probe.root + '/link', type: '1', link: '../escaped' },
];

for (const entry of unsafeTar) {
  test('a tar.gz refuses unsafe entry ' + entry.name + ' (type ' + (entry.type ?? '0') + ')', () => withServer(async ({ server, root }) => {
    await refused(run(testInstaller(root), serveTar(server, [entry])), 'invalid_input', /not safe to unpack/);
    await assertClean(root);
  }));
}

test('a tar.gz with the wrong checksum is refused before unpacking', () => withServer(async ({ server, root }) => {
  const artifact = serveTar(server, [{ name: probe.root + '/../escaped' }], 'a'.repeat(64));
  const phases: string[] = [];
  await refused(run(testInstaller(root), artifact, { progress: value => { phases.push(value.phase); } }), 'invalid_input', /published checksum/);
  assert.equal(phases.includes('unpacking'), false);
  await assertClean(root);
}));

const unsafe: [string, ZipEntry[], { entries: number; bytes: number }?][] = [
  ['a parent-folder name (zip slip)', [...goodEntries, { name: probe.root + '/../evil', data: 'x' }]],
  ['an absolute name', [...goodEntries, { name: '/tmp/evil', data: 'x' }]],
  ['a backslash name', [...goodEntries, { name: probe.root + '\\evil', data: 'x' }]],
  ['a drive letter', [...goodEntries, { name: 'C:/evil', data: 'x' }]],
  ['a symlink', [...goodEntries, { name: probe.root + '/link', data: '/etc/passwd', mode: 0o120777 }]],
  ['a device file', [...goodEntries, { name: probe.root + '/device', data: '', mode: 0o020644 }]],
  ['an encrypted entry', [...goodEntries, { name: probe.root + '/secret', data: 'x', flags: 1 }]],
  ['a duplicate name', [...goodEntries, { name: probe.root + '/NOTICE', data: 'again' }]],
  ['names that differ only by case', [...goodEntries, { name: probe.root + '/notice', data: 'x' }]],
  ['a file over a folder name', [...goodEntries, { name: probe.root + '/licenses', data: 'x' }]],
  ['a file outside the top folder', [...goodEntries, { name: 'other/' + probe.executable, data: 'x' }]],
  ['an unsupported compression method', [...goodEntries, { name: probe.root + '/packed', data: 'x', method: 12 }]],
  ['damaged compressed data', [...goodEntries, { name: probe.root + '/broken', data: Buffer.from([0xff, 0xff, 0xff, 0xff]), method: 8 }]],
  ['no program', goodEntries.filter(entry => !entry.name.endsWith(probe.executable))],
  ['a program name that differs only by case', goodEntries.map(entry => entry.name === probe.root + '/' + probe.executable ? { ...entry, name: probe.root + '/Probe-Engine' } : entry)],
  ['too many entries', goodEntries, { entries: 3, bytes: 1_000_000 }],
  ['too many unpacked bytes', [...goodEntries, { name: probe.root + '/big', data: Buffer.alloc(4096) }], { entries: 256, bytes: 1024 }],
];
for (const [label, entries, limits] of unsafe) {
  test('an archive with ' + label + ' is refused and leaves nothing behind', () => withServer(async ({ server, root }) => {
    const body = zipArchive(entries);
    server.serve('/engine.zip', body);
    await refused(run(testInstaller(root, limits ? { limits } : {}), artifactFor(server, body)), 'invalid_input', /not safe to unpack/);
    await assertClean(root);
  }));
}

test('a download whose checksum does not match is refused before unpacking', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  await refused(run(testInstaller(root), artifactFor(server, body, { sha256: 'a'.repeat(64) })), 'invalid_input', /published checksum/);
  await assertClean(root);
}));

test('downloads of the wrong length are refused: a mismatched header, a longer body and a truncated one', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  await refused(run(testInstaller(root), artifactFor(server, body, { size: body.length - 1 })), 'invalid_input', /expected size/);
  server.route('/chunked', (_, res) => { res.writeHead(200); res.write(body); res.end(); });
  await refused(run(testInstaller(root), artifactFor(server, body, { path: '/chunked', size: body.length - 10 })), 'invalid_input', /expected size/);
  await refused(run(testInstaller(root), artifactFor(server, body, { path: '/chunked', size: body.length + 10 })), 'invalid_input', /expected size/);
  server.route('/truncated', (_, res) => {
    res.writeHead(200, { 'content-length': body.length });
    res.write(body.subarray(0, 100));
    setTimeout(() => { res.destroy(); }, 20);
  });
  await refused(run(testInstaller(root), artifactFor(server, body, { path: '/truncated' })), 'unavailable', /did not finish/);
  await assertClean(root);
}));

test('only allowed URLs are visited: HTTPS by default, the policy on every redirect hop, and at most five hops', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  const artifact = artifactFor(server, body);
  const build = artifact.artifacts['linux-x64'];
  assert.ok(build);
  const plain = { ...artifact, artifacts: { 'linux-x64': { ...build, url: server.url('/engine.zip') } } };
  await refused(run(createEngineInstaller({ root, platform: 'linux-x64', freeSpace: async () => 2 ** 40 }), plain), 'unavailable', /HTTPS is required/);
  await refused(run(testInstaller(root, { allowUrl: () => true }), plain), 'unavailable', /HTTPS is required/);
  for (const [path, location] of [['/downgrade', server.url('/engine.zip')], ['/elsewhere', 'https://localhost:' + server.port + '/engine.zip']] as const) {
    server.route(path, (_, res) => { res.writeHead(302, { location }).end(); });
    await refused(run(testInstaller(root), artifactFor(server, body, { path })), 'unavailable', /HTTPS is required/);
  }
  server.route('/loop', (_, res) => { res.writeHead(307, { location: '/loop' }).end(); });
  await refused(run(testInstaller(root), artifactFor(server, body, { path: '/loop' })), 'unavailable', /too many times/);
  server.route('/malformed', (_, res) => { res.writeHead(302, { location: 'http://[::1' }).end(); });
  await refused(run(testInstaller(root), artifactFor(server, body, { path: '/malformed' })), 'unavailable', /did not finish/);
  server.route('/missing', (_, res) => { res.writeHead(404).end(); });
  await refused(run(testInstaller(root), artifactFor(server, body, { path: '/missing' })), 'unavailable', /answered 404/);
  await assertClean(root);
}));

/** A server that sends the first part of the archive and then stops sending. */
function stall(server: ArchiveServer, body: Buffer) {
  server.route('/stall', (_, res) => { res.writeHead(200, { 'content-length': body.length }); res.write(body.subarray(0, 64)); });
}

test('cancelling a download stops it and cleans up', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  stall(server, body);
  const controller = new AbortController();
  const reason = new Refusal('unavailable', 'The download was cancelled.');
  const work = run(testInstaller(root), artifactFor(server, body, { path: '/stall' }), { signal: controller.signal, progress: value => { if (value.bytes > 0) controller.abort(reason); } });
  await assert.rejects(work, error => error === reason);
  await assertClean(root);
}));

test('a stalled download times out', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  stall(server, body);
  await refused(run(testInstaller(root, { timeouts: { connectMs: 2000, idleMs: 150 } }), artifactFor(server, body, { path: '/stall' })), 'unavailable', /stalled/);
  await assertClean(root);
}));

test('an install needs room for the archive and its files', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  await refused(run(testInstaller(root, { freeSpace: async () => 1000 }), artifactFor(server, body)), 'unavailable', /free disk space/);
  await assertClean(root);
}));

test('the downloaded version runs from its staged install folder', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  const calls: { command: string; args: readonly string[] }[] = [];
  const installer = testInstaller(root, { confinement: { sandbox: {
    async wrap(launch) {
      calls.push(launch);
      const verifyDirectory = 'if (process.cwd() !== ' + JSON.stringify(dirname(launch.command)) + ') process.exit(1); ';
      return { command: process.execPath, args: ['-e', verifyDirectory + 'console.log(' + JSON.stringify(probe.executable + ' ' + probe.version) + ')'] };
    },
    refusal: () => undefined,
  } } });
  await run(installer, artifactFor(server, body));
  assert.deepEqual(calls.map(call => call.args), [['--version']]);
  const command = calls[0]?.command ?? '';
  assert.ok(command.startsWith(join(root, 'engines', '.staging')), command);
  assert.ok(command.endsWith(join('release', probe.executable)), command);
}));

test('a program that does not report the pinned version is not installed', { skip: process.platform === 'win32' }, () => withServer(async ({ server, root }) => {
  const entries = goodEntries.map(entry => entry.name.endsWith(probe.executable) ? { ...entry, data: program(probe.executable + ' 9.9.9') } : entry);
  const body = zipArchive(entries);
  server.serve('/engine.zip', body);
  await refused(run(testInstaller(root), artifactFor(server, body)), 'invalid_input', /is not version 1\.2\.3/);
  await assertClean(root);
}));

test('a computer without a build cannot install, and startup sweeps unfinished downloads and removals', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  const installer = testInstaller(root, { platform: 'win32-x64' });
  const artifact = artifactFor(server, body);
  assert.equal(installer.build(artifact), undefined);
  await refused(run(installer, artifact), 'unavailable', /not available for this computer/);
  await mkdir(join(root, 'engines', '.staging', 'left-over'), { recursive: true });
  await mkdir(join(root, 'engines', '.trash', 'old'), { recursive: true });
  await installer.sweep();
  assert.deepEqual(await readdir(join(root, 'engines')), []);
}));

test('a failed swap puts the engine that was there back, and a good swap empties the trash', () => withServer(async ({ root }) => {
  const target = join(root, 'engines', probe.id, probe.version);
  const trash = join(root, 'engines', '.trash');
  await mkdir(target, { recursive: true });
  await writeFile(join(target, 'old'), 'old');
  await assert.rejects(replace({ staged: join(root, 'not-there'), target, trash }));
  assert.deepEqual(await readdir(target), ['old'], 'The previous engine is back in place.');
  assert.deepEqual(await readdir(trash), []);
  const staged = join(root, 'staged');
  await mkdir(staged);
  await writeFile(join(staged, 'new'), 'new');
  await replace({ staged, target, trash });
  assert.deepEqual(await readdir(target), ['new']);
  assert.deepEqual(await readdir(trash), []);
}));

test('a disk or quota that fills during an install is reported as a lack of room', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  const artifact = artifactFor(server, body);
  const failure = (code: string) => Object.assign(new Error(code), { code });
  const failingAt = (phase: EngineProgress['phase'], error: Error) =>
    run(testInstaller(root), artifact, { progress: value => { if (value.phase === phase) throw error; } });
  for (const code of ['ENOSPC', 'EDQUOT']) {
    await refused(failingAt('unpacking', failure(code)), 'unavailable', /free disk space/);
    await assertClean(root);
  }
  const denied = failure('EACCES');
  await assert.rejects(failingAt('unpacking', denied), error => error === denied);
  await assertClean(root);
  // The last report comes after the engine is in place, outside Jini's part of the install.
  await refused(failingAt('done', failure('ENOSPC')), 'unavailable', /free disk space/);
}));

test('a reinstall that fails leaves the engine that was there', () => withServer(async ({ server, root }) => {
  const body = zipArchive(goodEntries);
  server.serve('/engine.zip', body);
  const installer = testInstaller(root);
  await run(installer, artifactFor(server, body));
  await writeFile(join(engineFolder(root), 'kept'), 'kept');
  await refused(run(installer, artifactFor(server, body, { sha256: 'a'.repeat(64) })), 'invalid_input', /published checksum/);
  assert.equal(await readFile(join(engineFolder(root), 'kept'), 'utf8'), 'kept');
  assert.deepEqual(await readdir(join(root, 'engines', '.staging')), []);
}));

test('archive refusals speak of the engine and its program', () => withServer(async ({ server, root }) => {
  const encrypted = zipArchive([...goodEntries, { name: probe.root + '/secret', data: 'x', flags: 1 }]);
  server.serve('/engine.zip', encrypted);
  await refused(run(testInstaller(root), artifactFor(server, encrypted)), 'invalid_input', /^The engine archive is not safe to unpack: it holds encrypted files\.$/);
  const empty = zipArchive(goodEntries.filter(entry => !entry.name.endsWith(probe.executable)));
  server.serve('/engine.zip', empty);
  // A `files` release holds no program, and its missing entry file is reported in the same words.
  for (const kind of ['program', 'files'] as const) {
    const artifact = { ...artifactFor(server, empty), ...kind === 'files' ? { kind } : {} };
    await refused(run(testInstaller(root), artifact), 'invalid_input', /^The engine archive is not safe to unpack: the program is missing\.$/);
  }
  await assertClean(root);
}));

test('install version checks are confined and notice files survive replacement and upgrade', { skip: process.platform === 'win32' },
  () => withServer(async ({ server, root }) => {
    const launches: { command: string; args: readonly string[]; readable: readonly string[]; writable: readonly string[] }[] = [];
    const installer = testInstaller(root, { confinement: { sandbox: {
      async wrap(launch, scope) { launches.push({ ...launch, ...scope }); return launch; },
      refusal: () => undefined,
    } } });
    const notices = [{ name: 'LICENSE', text: 'The engine license.' }];
    const first = zipArchive(goodEntries);
    server.serve('/engine.zip', first);
    const release = { ...artifactFor(server, first), notices };
    await run(installer, release);
    await run(installer, release);
    const version = '1.2.4';
    const upgraded = zipArchive(goodEntries.map(entry => entry.name.endsWith('/' + probe.executable)
      ? { ...entry, data: program(probe.executable + ' ' + version) } : entry));
    server.serve('/engine.zip', upgraded);
    await run(installer, { ...artifactFor(server, upgraded), notices, version });
    for (const value of [probe.version, version]) {
      const installed = join(root, 'engines', probe.id, value);
      assert.equal(await readFile(join(installed, 'NOTICES', 'LICENSE'), 'utf8'), notices[0]?.text);
      assert.equal(await readFile(join(installed, 'NOTICE'), 'utf8'), 'notice');
    }
    assert.equal(launches.length, 3);
    for (const launch of launches) {
      assert.deepEqual(launch.args, ['--version']);
      assert.deepEqual(launch.writable, []);
      assert.match(launch.command, /\.staging/);
      assert.deepEqual(launch.readable, process.platform === 'linux' ? [] : [dirname(launch.command)]);
    }
  }));
