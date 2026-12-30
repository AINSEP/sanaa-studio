// Starts the packaged app with no FFmpeg to be found on PATH and checks that it works with the copy inside it: the
// status Studio reports, and real video jobs on a clip made by that copy. Linux downloads Cisco OpenH264 at runtime
// and exercises export with the codec disabled and re-enabled. The app also imports and resizes a picture.
// Usage: node apps/desktop/scripts/smoke-ffmpeg.mjs   (after electron-builder --dir)
import { runProgram } from '@jini-ai/platform/process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { packagedApp } from './packaged-app.mjs';

const port = '9334';
const startMs = 60_000;
const jobMs = 90_000;
const callMs = 60_000;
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
let passed = false;
try {
  await launch(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x240:rate=25:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libvpx-vp9', '-b:v', '300k', '-c:a', 'libopus', clip], process.env);
  running = launch(app, linux ? ['--no-sandbox'] : [], { ...Object.fromEntries(inherited),
    PATH: nowhere, SANAA_DATA_DIR: join(work, 'data'), SANAA_AUTOMATION_PORT: port });
  // The app only closes by itself when it failed, so whichever ends first decides.
  await Promise.race([driveStudio(), running.then(() => { throw new Error('The app closed while its FFmpeg was checked.'); })]);
  passed = true;
} finally {
  stop.abort(new Error('The FFmpeg check ended.'));
  await running?.catch(() => undefined);
  // The server inherits the app's stderr, and the desktop records there why the server or a window stopped. On Linux
  // a dialog can also abort the app here, because GTK draws its icons with a bwrap that this PATH does not hold.
  if (!passed) console.log('The last lines of the app on stderr:\n' + (running?.stderr || '(nothing)'));
  await rm(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

async function driveStudio() {
  const browser = await connect();
  let checked = false;
  try {
    const page = await studioPage(browser);
    await checkStatus(page);
    await checkPicture(page);
    const data = (await readFile(clip)).toString('base64');
    const assetId = await importFile(page, { name: 'clip.webm', type: 'video/webm', data });
    if (linux) await checkLinuxCodec(page, assetId);
    else await checkMp4(page, assetId);
    checked = true;
  } finally {
    const closing = within(browser.close(), 'Closing the connection to the app', 10_000);
    // After a failed check, a second failure here must not replace the first.
    await (checked ? closing : closing.catch(error => console.log(error.message)));
  }
}

/** Gives one call to the app a limit: a dialog that blocks its main process leaves the call unanswered for good. */
function within(promise, step, ms = callMs) {
  const limit = new AbortController();
  const late = wait(ms, undefined, { signal: limit.signal })
    .then(() => { throw new Error(step + ' did not answer in ' + ms / 1000 + ' s.'); });
  return Promise.race([promise, late]).finally(() => limit.abort());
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
    const asked = page?.evaluate(() => fetch('/api/health').then(response => response.status));
    const health = await within(asked, 'The health check', 10_000).catch(() => undefined);
    if (health === 200) return page;
  }
  throw new Error('Studio did not open a working window in ' + startMs / 1000 + ' s.');
}

async function checkStatus(page) {
  const reply = await call(page, { id: 'media.ffmpeg.status', input: {} });
  console.log('FFmpeg status with no FFmpeg on PATH:', JSON.stringify(reply));
  const status = reply.value;
  expect(status?.ready && status.source === 'package', 'the app reports its own FFmpeg as ready');
  expect(Boolean(status.unavailable?.includes('encode')) === linux, 'only Linux starts without MP4 export');
  if (linux) {
    expect(status.openh264?.enabled && !status.openh264.installed && !status.openh264.usable, 'Cisco OpenH264 starts enabled and missing');
  } else {
    expect(!status.openh264, 'the Cisco OpenH264 control is absent');
  }
}

async function checkLinuxCodec(page, assetId) {
  const installed = await call(page, { id: 'media.ffmpeg.install', input: {} }, 'Installing Cisco OpenH264 with FFmpeg');
  expect(installed.value?.openh264?.installed && installed.value.openh264.usable,
    'the installer verified a usable Cisco OpenH264 binary: ' + JSON.stringify(installed));
  const toggle = async enabled => {
    const reply = await call(page, { id: 'media.ffmpeg.codec.set', input: { enabled } });
    const codec = reply.value?.openh264;
    expect(codec?.installed && codec.enabled === enabled && codec.usable === enabled,
      'Cisco OpenH264 is ' + (enabled ? 'on' : 'off') + ': ' + JSON.stringify(reply));
  };
  await toggle(false);
  await checkWithoutH264(page, assetId);
  await toggle(true);
  await checkMp4(page, assetId);
}

async function checkPicture(page) {
  const data = await within(page.evaluate(async () => {
    const canvas = new OffscreenCanvas(320, 240);
    canvas.getContext('2d').fillRect(0, 0, 160, 240);
    const blob = await canvas.convertToBlob();
    return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
  }), 'Drawing the test picture');
  const id = await importFile(page, { name: 'picture.png', type: 'image/png', data });
  const reply = await call(page, { id: 'asset.look', input: { id, maxSize: 64 } });
  const png = Buffer.from(reply.value?.content[0].data ?? '', 'base64');
  const resized = png.length > 24 && png.readUInt32BE(16) === 64 && png.readUInt32BE(20) === 48;
  expect(resized, 'a picture is resized: ' + JSON.stringify(reply).slice(0, 300));
}

async function importFile(page, { name, type, data }) {
  const staged = await within(page.evaluate(async ({ name, type, data }) => {
    const body = new Blob([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))], { type });
    return (await fetch('/api/uploads?name=' + name, { method: 'POST', body })).json();
  }, { name, type, data }), 'The upload of ' + name);
  const id = randomUUID();
  const reply = await call(page, { id: 'asset.import', input: { id, uploadId: staged.uploadId, name, folderId: null } });
  expect(reply.ok, name + ' is filed in the Library: ' + JSON.stringify(reply));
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

function call(page, request, step = request.id) {
  return within(page.evaluate(async request => (await fetch('/api/tools/call', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
  })).json(), request), step);
}

async function job(page, { id, input }) {
  const jobId = randomUUID();
  let reply = await call(page, { id, input: { id: jobId, ...input } });
  for (const deadline = Date.now() + jobMs; Date.now() < deadline; await wait(500)) {
    if (!reply.ok) return { state: 'failed', message: reply.message };
    if (['succeeded', 'failed', 'cancelled'].includes(reply.value.state)) return reply.value;
    reply = await call(page, { id: 'video.job.get', input: { id: jobId } }, 'video.job.get for ' + id);
  }
  throw new Error(id + ' did not finish in ' + jobMs / 1000 + ' s.');
}

function expect(passed, what) {
  if (!passed) throw new Error('Expected that ' + what);
  console.log('ok:', what.split(':')[0]);
}
