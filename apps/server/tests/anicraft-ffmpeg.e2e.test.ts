/**
 * Studio's published FFmpeg inside the real macOS sandbox, and a video import through the real AniCraft engine. It
 * downloads both, so `pnpm test` leaves it out; the Craft modules workflow runs it on macOS.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';
import { asset, craftFinalStates, craftJob } from '@sanaa/contracts';
import { createConfinement, runConfined } from '../src/adapters/craft/confined.js';
import { homeEnv } from '../src/adapters/craft/headless.js';
import { createInstaller } from '../src/adapters/media/installer.js';
import { installedFfmpeg } from '../src/adapters/media/studio-ffmpeg.js';
import { compose } from '../src/composition/index.js';
import { install } from './fixtures/craft-live.js';
import { craftCases, createSource } from './fixtures/craft-live-media.js';
import { gone, waitForPid } from './fixtures/photocraft.js';

const run = promisify(execFile);
const mac = { skip: process.platform !== 'darwin' && 'Requires macOS Seatbelt (sandbox-exec).', timeout: 600_000 };
const messages = { timeout: 'timed out', overflow: 'printed too much', refused: 'refused' };
/** Prints one line per decoded frame, then FFmpeg's exit code. */
const decode = 'f="$1"; shift; "$f" -nostdin -hide_banner -v error "$@" -f framecrc - 2>&1; echo "exit $?"';
/** Starts an endless FFmpeg, records its pid and waits for it. */
const endless = '"$1" -nostdin -v error -re -f lavfi -i testsrc -f null - & echo $! > "$2"; wait';

let root = '';
let ffmpeg = '';

before(async () => {
  if (mac.skip) return;
  root = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-ffmpeg-sandbox-')));
  const installer = createInstaller({ root, path: '', windows: false });
  await installer.install();
  const found = await installer.discover(undefined, 'package');
  assert.ok(found.ffmpeg, 'Studio’s FFmpeg package did not install.');
  ffmpeg = await realpath(found.ffmpeg);
}, { timeout: 600_000 });

after(() => root ? rm(root, { recursive: true, force: true }) : undefined);

type JobRun = { script: string; args?: readonly string[]; programs?: readonly string[]; signal?: AbortSignal; timeout?: number };

/** A job folder shaped like an engine's, with bash standing in for the engine that starts FFmpeg. */
async function sandboxJob() {
  const staging = join(root, 'work', randomUUID());
  const [input, output, home] = [join(staging, 'in'), join(staging, 'out'), join(staging, 'home')];
  await Promise.all([input, output, join(home, 'tmp')].map(folder => mkdir(folder, { recursive: true })));
  const confinement = createConfinement({ root, label: 'AniCraft', sandbox: 'staging-only' });
  const start = ({ script, args = [], programs = [ffmpeg], signal = AbortSignal.timeout(60_000), timeout = 60_000 }: JobRun) =>
    runConfined({ command: '/bin/bash', args: ['-c', script, 'job', ffmpeg, ...args], cwd: home, env: homeEnv(home),
      signal, timeout, label: 'AniCraft', maxStdout: 65_536, messages },
    { staging, readable: [staging], writable: [output, home], programs }, confinement);
  return { input, output, start };
}

const makeClip = (path: string) => run(ffmpeg, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=10:duration=1',
  '-c:v', 'mpeg2video', '-f', 'mpegts', path]);

test('the job can start Studio’s FFmpeg and no other program', mac, async () => {
  const job = await sandboxJob();
  const script = '"$1" -version >/dev/null 2>&1 && echo ffmpeg-started; /bin/ls / >/dev/null 2>&1 || echo ls-refused';
  assert.equal(await job.start({ script }), 'ffmpeg-started\nls-refused\n');
  assert.equal(await job.start({ script: '"$1" -version >/dev/null 2>&1 || echo ffmpeg-refused', programs: [] }), 'ffmpeg-refused\n');
});

test('FFmpeg in the job has no network', mac, async context => {
  let connections = 0;
  const server = createServer(socket => { connections += 1; socket.destroy(); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  context.after(() => server.close());
  const url = 'tcp://127.0.0.1:' + (server.address() as AddressInfo).port;
  await assert.rejects(run(ffmpeg, ['-nostdin', '-v', 'error', '-i', url, '-f', 'null', '-'], { timeout: 30_000 }));
  assert.equal(connections, 1, 'the control without a sandbox must connect');
  const job = await sandboxJob();
  assert.match(await job.start({ script: decode, args: ['-i', url] }), /Operation not permitted/);
  assert.equal(connections, 1);
});

const playlist = (segment: string) => '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n' + segment + '\n#EXT-X-ENDLIST\n';

test('FFmpeg in the job reads nothing outside it, directly or through a concat list or playlist', mac, async () => {
  const job = await sandboxJob();
  const [inside, outside] = [join(job.input, 'clip.ts'), join(root, 'private-' + randomUUID() + '.ts')];
  await makeClip(inside);
  await copyFile(inside, outside);
  const inputs = async (name: string, target: string) => {
    const [list, hls] = [join(job.input, name + '.txt'), join(job.input, name + '.m3u8')];
    await writeFile(list, "file '" + target + "'\n");
    await writeFile(hls, playlist(target));
    return [['-i', target], ['-f', 'concat', '-safe', '0', '-i', list], ['-allowed_extensions', 'ALL', '-i', hls]];
  };
  for (const args of await inputs('inside', inside)) {
    assert.match(await job.start({ script: decode, args }), /^0,[\s\S]*^exit 0$/m, args.join(' '));
  }
  const [direct, concat, hls] = await inputs('outside', outside);
  for (const args of [direct!, concat!]) {
    const output = await job.start({ script: decode, args });
    assert.match(output, /Operation not permitted/, args.join(' '));
    assert.doesNotMatch(output, /^0,/m);
  }
  assert.doesNotMatch(await job.start({ script: decode, args: hls! }), /^0,/m);
});

test('FFmpeg is gone when its job times out', mac, async () => {
  const job = await sandboxJob();
  const pidFile = join(job.output, 'pid');
  const running = job.start({ script: endless, args: [pidFile], timeout: 5_000 });
  const rejected = assert.rejects(running, /timed out/);
  const pid = await waitForPid(pidFile);
  await rejected;
  await gone(pid);
});

test('FFmpeg is gone when its job is cancelled', mac, async () => {
  const job = await sandboxJob();
  const pidFile = join(job.output, 'pid');
  const stop = new AbortController();
  const running = job.start({ script: endless, args: [pidFile], signal: stop.signal });
  const rejected = assert.rejects(running);
  const pid = await waitForPid(pidFile);
  assert.doesNotThrow(() => process.kill(pid, 0));
  stop.abort(new Error('cancelled by the test'));
  await rejected;
  await gone(pid);
});

type Host = Awaited<ReturnType<typeof compose>>;

async function value(host: Host, id: string, input: unknown) {
  const result = await host.dispatcher.call({ id, input }, 'owner');
  assert.ok(result.ok, id + ': ' + JSON.stringify(result));
  return result.value;
}

async function importFile(host: Host, bytes: Buffer, name: string) {
  const { uploadId } = await host.files.stage(bytes, { name });
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name, folderId: null })).id;
}

async function animationJob(host: Host, input: { assetId: string; videoAssetId: string }) {
  const id = randomUUID();
  const steps = [{ command: 'file.video_info', params: {} }, { command: 'file.import_video', params: {} }];
  await value(host, 'anim.run_command', { id, ...input, steps });
  const signal = AbortSignal.timeout(240_000);
  for (;;) {
    const job = craftJob.loose().parse(await value(host, 'anim.job.get', { id }));
    if (craftFinalStates.includes(job.state)) return { id, job };
    await wait(200, undefined, { signal });
  }
}

async function makeSoundClip(folder: string, program: string) {
  const path = join(folder, 'clip.mp4');
  await run(program, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=24:duration=1',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', path]);
  return readFile(path);
}

async function studio(folder: string) {
  // An empty PATH, so only the package installed through Studio can count.
  return compose({ root: folder, path: '', parentPid: process.pid, pid: process.pid, windows: false });
}

test('the real AniCraft imports a video with Studio’s FFmpeg once it is installed, and says how to install it before', mac, async context => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'sanaa-anicraft-ffmpeg-')));
  const previous = process.env.SANAA_DATA_DIR;
  process.env.SANAA_DATA_DIR = folder;
  let host: Host | undefined;
  // Close before removing the folder: the running Studio still writes in it.
  context.after(async () => {
    await host?.close();
    if (previous === undefined) delete process.env.SANAA_DATA_DIR;
    else process.env.SANAA_DATA_DIR = previous;
    await rm(folder, { recursive: true, force: true });
  });
  host = await studio(folder);
  await install(host, 'anicraft', (stage, detail) => context.diagnostic(stage + ': ' + JSON.stringify(detail)));
  const document = await createSource(craftCases.find(entry => entry.engine === 'anicraft')!, folder);
  assert.ok(document);
  const assetId = await importFile(host, document, 'shape.anicraft');
  const videoAssetId = await importFile(host, await makeSoundClip(folder, ffmpeg), 'clip.mp4');

  const without = await animationJob(host, { assetId, videoAssetId });
  assert.equal(without.job.state, 'failed', JSON.stringify(without.job));
  assert.match(JSON.stringify(without.job), /media\.ffmpeg\.install/);

  await value(host, 'media.ffmpeg.install', {});
  assert.ok(await installedFfmpeg({ root: folder, path: '', windows: false })(AbortSignal.timeout(30_000)));
  const imported = await animationJob(host, { assetId, videoAssetId });
  assert.equal(imported.job.state, 'succeeded', JSON.stringify(imported.job));
  const output = asset.parse(await value(host, 'asset.get', { id: imported.id }));
  const { size } = await stat(host.library.locate(output).path);
  assert.ok(size > document.length, 'the imported frames and sound are in the saved document');
});
