// Starts the packaged app with no FFmpeg to be found on PATH and checks that it works with the copy inside it: the
// status Studio reports, and real video jobs on a clip made by that copy. Linux has no H.264 encoder in it, so there
// an MP4 job must be refused with what to install.
// Usage: node apps/desktop/scripts/smoke-ffmpeg.mjs   (after electron-builder --dir)
import { runProgram } from '@jini-ai/platform/process';
import { randomUUID } from 'node:crypto';
import { access, constants, mkdtemp, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { packagedApp } from './packaged-app.mjs';

const port = '9334';
const startMs = 60_000;
const jobMs = 90_000;
const totalMs = 8 * 60_000;
const linux = process.platform === 'linux';

const app = await packagedApp();
const resources = process.platform === 'darwin' ? join(dirname(app), '..', 'Resources') : join(dirname(app), 'resources');
const ffmpeg = join(resources, 'payload', 'ffmpeg', 'bin', process.platform + '-' + process.arch,
  process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');

const work = await mkdtemp(join(tmpdir(), 'sanaa-smoke-ffmpeg-'));
const nowhere = await mkdtemp(join(work, 'no-programs-'));
const clip = join(work, 'clip.webm');
const stop = new AbortController();
const inherited = Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'path');
const launch = (command, args, env) => runProgram({
  command, args, env, signal: stop.signal, timeout: totalMs, label: 'Sanaa Studio', maxStdout: 16 * 1024 * 1024,
  output: text => process.stdout.write(text), refuses: () => false,
  messages: { timeout: 'The program did not finish.', overflow: 'The program printed too much.', refused: 'The program refused to start.' },
});
let running;
try {
  // GTK on Linux draws its icons through bwrap, which it looks up on PATH, and aborts the whole app without it.
  if (linux) await linkFromPath('bwrap', nowhere);
  await launch(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libvpx-vp9', '-b:v', '300k', '-c:a', 'libopus', clip], process.env);
  running = launch(app, linux ? ['--no-sandbox'] : [], { ...Object.fromEntries(inherited),
    PATH: nowhere, SANAA_DATA_DIR: join(work, 'data'), SANAA_AUTOMATION_PORT: port });
  // The app only closes by itself when it failed, so whichever ends first decides.
  await Promise.race([driveStudio(), running.then(() => { throw new Error('The app closed while its FFmpeg was checked.'); })]);
} finally {
  stop.abort(new Error('The FFmpeg check ended.'));
  await running?.catch(() => undefined);
  await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

/** Links one program of this script's own PATH into a folder, when it is there. */
async function linkFromPath(name, directory) {
  for (const folder of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const program = resolve(folder, name);
    if (await access(program, constants.X_OK).then(() => true, () => false)) return symlink(program, join(directory, name));
  }
}

async function driveStudio() {
  const browser = await connect();
  try {
    const page = await studioPage(browser);
    await checkStatus(page);
    const assetId = await importClip(page);
    await (linux ? checkWithoutH264(page, assetId) : checkMp4(page, assetId));
  } finally {
    await browser.close();
  }
}

async function connect() {
  for (const deadline = Date.now() + startMs; ; await wait(500)) {
    try { return await chromium.connectOverCDP('http://127.0.0.1:' + port, { noDefaults: true }); }
    catch (error) { if (Date.now() > deadline) throw error; }
  }
}

async function studioPage(browser) {
  for (const deadline = Date.now() + startMs; Date.now() < deadline; await wait(500)) {
    const page = browser.contexts().flatMap(context => context.pages()).find(open => open.url().startsWith('sanaa://studio/'));
    const health = await page?.evaluate(() => fetch('/api/health').then(response => response.status)).catch(() => undefined);
    if (health === 200) return page;
  }
  throw new Error('Studio did not open a working window in ' + startMs / 1000 + ' s.');
}

async function checkStatus(page) {
  const reply = await call(page, { id: 'media.ffmpeg.status', input: {} });
  console.log('FFmpeg status with no FFmpeg on PATH:', JSON.stringify(reply));
  const status = reply.value;
  expect(status?.ready && status.source === 'package', 'the app reports its own FFmpeg as ready');
  expect(Boolean(status.unavailable?.includes('encode')) === linux, 'only Linux reports that it cannot make MP4');
}

async function importClip(page) {
  const data = (await readFile(clip)).toString('base64');
  const staged = await page.evaluate(async data => {
    const body = new Blob([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))], { type: 'video/webm' });
    return (await fetch('/api/uploads?name=clip.webm', { method: 'POST', body })).json();
  }, data);
  const id = randomUUID();
  const reply = await call(page, { id: 'asset.import', input: { id, uploadId: staged.uploadId, name: 'clip.webm', folderId: null } });
  expect(reply.ok, 'the clip is filed in the Library: ' + JSON.stringify(reply));
  return id;
}

async function checkMp4(page, assetId) {
  const trimmed = await job(page, { id: 'video.trim', input: { assetId, startMs: 0, endMs: 1000 } });
  expect(trimmed.state === 'succeeded', 'a trim to MP4 succeeds: ' + trimmed.message);
  const probed = await job(page, { id: 'video.probe', input: { assetId: trimmed.result.assetId } });
  console.log('The trimmed file:', JSON.stringify(probed.result));
  expect(probed.result?.probe?.videoCodec === 'h264', 'the trimmed file is H.264');
}

async function checkWithoutH264(page, assetId) {
  const probed = await job(page, { id: 'video.probe', input: { assetId } });
  expect(probed.state === 'succeeded', 'a probe succeeds: ' + probed.message);
  const poster = await job(page, { id: 'video.poster', input: { assetId, atMs: 500 } });
  expect(poster.state === 'succeeded', 'a still frame is saved: ' + poster.message);
  const trimmed = await job(page, { id: 'video.trim', input: { assetId, startMs: 0, endMs: 1000 } });
  console.log('MP4 without an H.264 encoder:', trimmed.message);
  expect(trimmed.state === 'failed' && /libx264/.test(trimmed.message), 'an MP4 job is refused with what to install');
}

function call(page, request) {
  return page.evaluate(async request => (await fetch('/api/tools/call', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
  })).json(), request);
}

async function job(page, { id, input }) {
  const jobId = randomUUID();
  let reply = await call(page, { id, input: { id: jobId, ...input } });
  for (const deadline = Date.now() + jobMs; Date.now() < deadline; await wait(500)) {
    if (!reply.ok) return { state: 'failed', message: reply.message };
    if (['succeeded', 'failed', 'cancelled'].includes(reply.value.state)) return reply.value;
    reply = await call(page, { id: 'video.job.get', input: { id: jobId } });
  }
  throw new Error(id + ' did not finish in ' + jobMs / 1000 + ' s.');
}

function expect(passed, what) {
  if (!passed) throw new Error('Expected that ' + what);
  console.log('ok:', what.split(':')[0]);
}
