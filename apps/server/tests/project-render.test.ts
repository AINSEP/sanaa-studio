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
import { renderAssetIds, renderDurationMs } from '../src/adapters/media/project-render.js';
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
  assert.equal(encoderFor({ source: 'PATH', platform: 'darwin' }), 'path');
});

test('capabilities reject missing encoder, loudnorm and caption burning with typed messages', async () => {
  const installer = createInstaller({ path, windows }, { roots: [] });
  const signal = AbortSignal.timeout(5000);
  const check = (listing: string) => selectTools({ installer: { ...installer, discover: async () =>
    ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', source: 'PATH' }) }, run: async () => listing },
  { operation: 'render', plan: { ...plan, burnCaptions: true } }, signal);
  await assert.rejects(check('V..... libx264rgb'), { code: 'unavailable', message: /libx264/ });
  await assert.rejects(check('V..... libx264\n... subtitles'), { code: 'unavailable', message: /loudnorm/ });
  await assert.rejects(check('V..... libx264\n... loudnorm\n... ass Render subtitles'), { code: 'invalid_input', message: /SRT/ });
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
  const { stderr } = await run('ffmpeg', ['-i', file, '-vn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-']);
  const loudness = Number(/"input_i"\s*:\s*"([^"]+)"/.exec(stderr)?.[1]);
  assert.ok(Math.abs(loudness + 14) <= 2, String(loudness));
}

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
  assert.deepEqual(await host.library.counts({}), { all: 4, videos: 2, images: 0, trash: 0 });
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
  assert.ok(stdout.split(/\s+/).includes('libx264'), 'The render suite requires FFmpeg with libx264 on PATH.');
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
    assert.equal(maxMediaBytes, 64 * 1024 ** 2);
    assert.equal(maxRenderBytes, 512 * 1024 ** 2);
    await writeFile(file, '0000ftypisom');
    await truncate(file, maxMediaBytes + 1);
    await assert.rejects(files.seal(file), { code: 'invalid_input', message: /64 MiB/ });
    assert.equal((await files.sealRender(file)).bytes, maxMediaBytes + 1);
    await truncate(file, maxRenderBytes + 1);
    await assert.rejects(files.sealRender(file), { code: 'invalid_input', message: /512 MiB/ });
  } finally { await files.close(); await rm(root, { recursive: true, force: true }); }
});
