import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { exampleId, job, project, type RenderPlan } from '@sanaa/contracts';
import { captions } from '@sanaa/project-formats/captions';
import { cut } from '../../../features/project/testing/fixture.js';
import { encoderFor, selectTools } from '../src/adapters/media/capability.js';
import { createMediaFiles, maxMediaBytes, maxRenderBytes } from '../src/adapters/media/files.js';
import { createInstaller } from '../src/adapters/media/installer.js';
import { projectFilterGraph, renderAssetIds, renderDurationMs } from '../src/adapters/media/project-render.js';
import { compose } from '../src/composition/index.js';

const exec = promisify(execFile);
const run = (command: string, args: string[]) => exec(command, args, { timeout: 20_000 });
const path = process.env.PATH ?? '';
const windows = process.platform === 'win32';
type Host = Awaited<ReturnType<typeof compose>>;
const preset = 'landscape-720p';
const cues = [{ startMs: 500, endMs: 1200, text: 'Opening shot' }];
const duration = { value: 120, rate: 30 };
const start = { value: 0, rate: 30 };
const clip = { kind: 'clip' as const, assetId: exampleId, sourceStart: start, start, duration };
const plan: RenderPlan = { preset, fps: 30, projectId: exampleId, revision: 0, duration,
  video: [clip], audio: [[clip]], captions: cues, burnCaptions: false };

test('asset mapping deduplicates clips and only macOS packages select VideoToolbox', () => {
  assert.deepEqual(renderAssetIds(plan), [exampleId]);
  assert.equal(renderDurationMs(plan), 4000);
  assert.equal(encoderFor({ source: 'package', platform: 'darwin' }), 'videotoolbox');
  assert.equal(encoderFor({ source: 'package', platform: 'linux' }), 'path');
  assert.equal(encoderFor({ source: 'package', platform: 'win32' }), 'mediafoundation');
  assert.equal(encoderFor({ source: 'PATH', platform: 'darwin' }), 'path');
});

test('capabilities reject missing encoder, alimiter and caption burning with typed messages', async () => {
  const installer = createInstaller({ path, windows }, { roots: [] });
  const signal = AbortSignal.timeout(5000);
  const check = (listing: string, audio = [[clip], [clip]], help = '') => selectTools({ installer: { ...installer, discover: async () =>
    ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', source: 'PATH' }) }, run: async ({ args }) => args.includes('filter=alimiter') ? help : listing },
  { operation: 'render', plan: { ...plan, audio, burnCaptions: true } }, signal);
  await assert.rejects(check('V..... libx264rgb'), { code: 'unavailable', message: /libx264/ });
  await assert.rejects(check('V..... libx264\n... subtitles'), { code: 'unavailable', message: /alimiter/ });
  await assert.rejects(check('V..... libx264\n... alimiter\n... ass Render subtitles'), { code: 'invalid_input', message: /SRT/ });
  const filters = 'V..... libx264\n... subtitles\n... alimiter';
  assert.equal((await check(filters, undefined, '   latency  <boolean> compensate delay')).limiterLatency, true);
  assert.equal((await check(filters)).limiterLatency, false);
  assert.equal((await check('V..... libx264\n... subtitles', [[clip]])).limiterLatency, false);
});

test('the render graph limits only mixed tracks and compensates delay only where FFmpeg can', () => {
  const sources = [{ id: exampleId, path: 'sound.wav', probe: { channels: 2 } }];
  const graph = (audio: RenderPlan['audio'], limiterLatency: boolean) => projectFilterGraph({ plan: { ...plan, audio }, sources, limiterLatency });
  assert.doesNotMatch(graph([[clip]], true), /alimiter|loudnorm/);
  assert.match(graph([[clip], [clip]], true), /alimiter=limit=0\.841395:level=disabled:latency=1\[aout\]/);
  assert.match(graph([[clip], [clip]], false), /alimiter=limit=0\.841395:level=disabled\[aout\]/);
});

async function call(host: Host, id: string, input: object) {
  const result = await host.dispatcher.call({ id, input }, 'owner');
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

async function poll(host: Host, id: string, state: string) {
  for (let i = 0; i < 600; i++) {
    const current = job.parse(await call(host, 'video.job.get', { id }));
    if (current.state === state && (state !== 'running' || current.progress !== null)) return current;
    assert.ok(['running', 'queued'].includes(current.state), JSON.stringify(current));
    await delay(50);
  }
  throw new Error('Timed out waiting for ' + state);
}

const pictureSource = ['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=30'];
const soundSource = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'];
const pictureCodec = ['-c:v', 'mpeg4', '-pix_fmt', 'yuv420p', '-threads', '1'];
const fixtures = {
  picture: { name: 'picture.mp4', args: [...pictureSource, ...pictureCodec] },
  wav: { name: 'sound.wav', args: [...soundSource, '-c:a', 'pcm_s16le'] },
  'video-with-audio': { name: 'sound.mp4', args: [...pictureSource, ...soundSource, ...pictureCodec, '-c:a', 'aac'] },
};

async function generate(host: Host, root: string, kind: keyof typeof fixtures) {
  const { name, args } = fixtures[kind];
  const file = join(root, name);
  await run('ffmpeg', ['-v', 'error', ...args, '-t', '5', file]);
  const staged = await host.files.stage(await readFile(file), { name });
  return host.library.import({ ...staged, id: randomUUID(), name, folderId: null });
}

function timeline() {
  const [track] = structuredClone(cut.tracks.children);
  assert.ok(track);
  const shot = track.children[1];
  assert.ok(shot);
  shot.source_range.start_time.value = 0;
  shot.source_range.duration = { ...shot.source_range.duration, rate: 30, value: 120 };
  track.children = [shot];
  const audio = { ...structuredClone(track), kind: 'Audio' };
  shot.source_range.duration.value = 90;
  return JSON.stringify({ ...cut, global_start_time: null, tracks: { ...cut.tracks, children: [track, audio] } });
}

async function link(host: Host, root: string, sound: 'wav' | 'video-with-audio' = 'wav') {
  const id = exampleId;
  await call(host, 'project.import', { id, text: timeline() });
  const refused = await host.dispatcher.call({ id: 'project.render', input: { id, revision: 0, preset } }, 'owner');
  assert.ok(refused.ok === false && refused.code === 'invalid_input');
  for (const track of [0, 1]) {
    const asset = await generate(host, root, track === 1 ? sound : 'picture');
    await call(host, 'project.clip.link', { id, revision: track, track, item: 0, assetId: asset.id });
  }
  await call(host, 'project.caption.update', { id, revision: 2, cues });
  await call(host, 'project.clip.split', { id, revision: 3, track: 0, item: 0, at: { value: 45, rate: 30 } });
}

async function verifyMedia(file: string) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  const { streams: [video, audio], format } = JSON.parse(stdout);
  assert.ok(Math.abs(Number(format.duration) - 4) <= 1 / 30);
  assert.equal(Number(video.nb_frames), 120);
  assert.deepEqual([video.codec_name, video.width, video.height, video.avg_frame_rate, video.pix_fmt, video.profile],
    ['h264', 1280, 720, '30/1', 'yuv420p', 'High']);
  assert.deepEqual([audio.codec_name, audio.sample_rate, audio.channels], ['aac', '48000', 2]);
  const data = await readFile(file);
  assert.ok(data.indexOf('moov') > 0 && data.indexOf('moov') < data.indexOf('mdat'));
  // The source tone averages -21.1 dBFS; a render keeps that level.
  const { mean } = await levels(file, 0.1, 2.9);
  assert.ok(Math.abs(mean + 21.1) <= 0.35, String(mean));
}

async function levels(file: string, from = 0, to = 4) {
  const { stderr } = await run('ffmpeg', ['-i', file, '-vn', '-af', `atrim=${from}:${to},volumedetect`, '-f', 'null', '-']);
  const read = (name: string) => Number(new RegExp(name + '_volume: (-?[\\d.]+) dB').exec(stderr)?.[1]);
  return { peak: read('max'), mean: read('mean') };
}

async function tone(host: Host, root: string, volume: number) {
  const name = `tone-${volume}.wav`;
  const file = join(root, name);
  await run('ffmpeg', ['-v', 'error', ...soundSource, '-af', 'volume=' + volume, '-t', '2', '-c:a', 'pcm_s16le', file]);
  const staged = await host.files.stage(await readFile(file), { name });
  return { file, id: (await host.library.import({ ...staged, id: randomUUID(), name, folderId: null })).id };
}

// Places each two-second tone on its own Audio track, one second after the start, and renders.
async function mix(host: Host, assetIds: string[]) {
  const id = randomUUID();
  await call(host, 'project.create', { id, name: 'Levels' });
  for (const [index, assetId] of assetIds.entries()) {
    if (index > 0) await call(host, 'project.track.add', { id, revision: 2 * index - 1, kind: 'Audio' });
    await call(host, 'project.clip.add', { id, revision: 2 * index, track: index + 1, at: { value: 30, rate: 30 }, assetId,
      sourceStart: start, duration: { value: 60, rate: 30 } });
  }
  const { jobId } = await call(host, 'project.render', { id, revision: 2 * assetIds.length - 1, preset }) as { jobId: string };
  const result = await poll(host, jobId, 'succeeded');
  assert.ok(result.result?.assetId);
  return host.library.locate(await host.library.get(result.result.assetId)).path;
}

test('project.render keeps clip volumes and timing, and only holds a loud mix under the ceiling', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-render-levels-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const host = await compose({ root, path, windows, parentPid: process.pid, pid: process.pid });
  try {
    const quiet = await tone(host, root, 0.35);
    const source = await levels(quiet.file);
    assert.ok(source.peak < -26, String(source.peak));
    const single = await mix(host, [quiet.id]);
    const kept = await levels(single, 1.1, 2.9);
    assert.ok(Math.abs(kept.peak - source.peak) <= 0.3 && Math.abs(kept.mean - source.mean) <= 0.3, JSON.stringify({ kept, source }));
    assert.ok((await levels(single, 0, 0.95)).peak < -60);
    const loud = await tone(host, root, 7);
    const summed = await mix(host, [loud.id, loud.id]);
    const { peak } = await levels(summed);
    assert.ok(peak <= -1 && peak > -2.5, String(peak));
    assert.ok((await levels(summed, 0, 0.95)).peak < -60);
    assert.ok((await levels(summed, 1, 1.05)).peak > -3);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', summed]);
    assert.ok(Math.abs(Number(stdout) - 3) <= 1 / 30, stdout);
  } finally { await host.close(); }
});

async function verifyOutput(host: Host) {
  const input = { id: exampleId, revision: 4, preset };
  const stale = await host.dispatcher.call({ id: 'project.render', input: { ...input, revision: 3 } }, 'owner');
  assert.ok(stale.ok === false && stale.code === 'conflict');
  const retried = { ...input, jobId: randomUUID() };
  const { jobId } = await call(host, 'project.render', retried) as { jobId: string };
  assert.equal(jobId, retried.jobId);
  const result = await poll(host, jobId, 'succeeded');
  assert.deepEqual(await call(host, 'project.render', retried), { jobId }, 'A retry finds the first render.');
  assert.equal(project.parse(await call(host, 'project.get', { id: exampleId })).revision, 4);
  assert.ok(result.result?.assetId);
  const asset = await host.library.get(result.result.assetId);
  await verifyMedia(host.library.locate(asset).path);
  const params = asset.provenance?.params;
  assert.ok(params && typeof params === 'object' && Array.isArray(params) === false && typeof params.sidecarAssetId === 'string');
  const sidecar = await host.library.get(params.sidecarAssetId);
  assert.equal(sidecar.mime, 'application/x-subrip');
  assert.deepEqual(captions.read('srt', await readFile(host.library.locate(sidecar).path, 'utf8')), cues);
  assert.deepEqual(await host.library.counts({}), { all: 4, videos: 2, images: 0, audio: 1, trash: 0 });
}

async function gapProject(host: Host, frames: number) {
  const id = randomUUID();
  const [track] = structuredClone(cut.tracks.children);
  const gap = track?.children[0];
  assert.ok(track && gap);
  gap.source_range.duration.value = frames;
  const text = JSON.stringify({ ...cut, tracks: { ...cut.tracks, children: [{ ...track, children: [gap] }] } });
  await call(host, 'project.import', { id, text });
  await call(host, 'project.caption.update', { id, revision: 0, cues });
  return id;
}

async function verifyBurn(host: Host) {
  const id = await gapProject(host, 48);
  const input = { id, revision: 1, preset: 'square-1080p', burnCaptions: true };
  const response = await host.dispatcher.call({ id: 'project.render', input }, 'owner');
  if (response.ok === false) {
    assert.equal(response.code, 'invalid_input');
    assert.match(response.message, /subtitles filter/);
    return;
  }
  const { jobId } = response.value as { jobId: string };
  const rendered = await poll(host, jobId, 'succeeded');
  assert.deepEqual([rendered.result?.probe?.width, rendered.result?.probe?.height], [1080, 1080]);
  assert.equal(rendered.result?.probe?.durationMs, 2000);
}

async function cancelLongRender(host: Host) {
  const id = await gapProject(host, 1440);
  const before = await host.library.counts({});
  const { jobId } = await call(host, 'project.render', { id, revision: 1, preset }) as { jobId: string };
  const running = await poll(host, jobId, 'running');
  assert.ok(running.request.operation === 'render' && renderDurationMs(running.request.plan) === 60_000);
  await call(host, 'video.job.cancel', { id: jobId });
  await poll(host, jobId, 'cancelled');
  assert.deepEqual(await host.library.counts({}), before);
}

test('project.render exports real MP4 and SRT, rejects unlinked media and cancels without filing assets', async () => {
  const { stdout } = await run('ffmpeg', ['-encoders']);
  assert.match(stdout, /^\s*V\S*\s+(?:libx264|libopenh264)\s/m,
    'The render suite requires an FFmpeg with a software H.264 encoder on PATH.');
  const root = await mkdtemp(resolve('.cache', 'sanaa-render-'));
  const host = await compose({ root, path, windows, parentPid: process.pid, pid: process.pid });
  try {
    await link(host, root);
    await verifyOutput(host);
    await verifyBurn(host);
    await cancelLongRender(host);
  } finally { await host.close(); await rm(root, { recursive: true, force: true }); }
});

test('project.render uses audio from an MP4 linked to the sound track', async context => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-render-video-audio-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const host = await compose({ root, path, windows, parentPid: process.pid, pid: process.pid });
  try {
    await link(host, root, 'video-with-audio');
    const { jobId } = await call(host, 'project.render', { id: exampleId, revision: 4, preset }) as { jobId: string };
    const result = await poll(host, jobId, 'succeeded');
    assert.ok(result.result?.assetId);
    const asset = await host.library.get(result.result.assetId);
    const file = host.library.locate(asset).path;
    await verifyMedia(file);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=duration', '-of', 'json', file]);
    const { streams } = JSON.parse(stdout);
    assert.equal(streams.length, 1);
    const audioDuration = Number(streams[0].duration);
    assert.ok(Math.abs(audioDuration - 4) <= 1 / 30, 'Expected 4 seconds of audio, got ' + audioDuration);
  } finally { await host.close(); }
});

test('only project render sealing accepts MP4 output above the ordinary media limit', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-limit-'));
  const files = await createMediaFiles(root);
  const file = join(root, 'sample.mp4');
  try {
    // Sparse files: only the header is read before the size is judged, so nothing this large is copied.
    assert.equal(maxMediaBytes, 2 * 1024 ** 3);
    assert.equal(maxRenderBytes, 4 * 1024 ** 3);
    await writeFile(file, '0000ftypisom');
    await truncate(file, maxMediaBytes + 1);
    await assert.rejects(files.seal(file), { code: 'invalid_input', message: /2 GiB/ });
    await truncate(file, maxRenderBytes + 1);
    await assert.rejects(files.sealRender(file), { code: 'invalid_input', message: /4 GiB/ });
    await truncate(file, 1024);
    assert.equal((await files.sealRender(file)).bytes, 1024);
  } finally { await files.close(); await rm(root, { recursive: true, force: true }); }
});
