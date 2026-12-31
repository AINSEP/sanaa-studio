import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { exampleId, type JobRequest, type RenderPlan, type TranscodePresetId } from '@sanaa/contracts';
import type { VideoSource } from '@sanaa/video';
import { renderArgs } from '../src/adapters/media/arguments.js';
import { createInstaller } from '../src/adapters/media/installer.js';
import { selectTools } from '../src/adapters/media/capability.js';
import { runProcess } from '../src/adapters/media/process.js';
import { projectFilterGraph } from '../src/adapters/media/project-render.js';

const sources: VideoSource[] = [{ id: 'source', path: '/tmp/input.mp4', probe: { durationMs: 1000 } }];

function transcode(preset?: TranscodePresetId) {
  const request: JobRequest = { operation: 'transcode', assetId: 'source', ...(preset ? { preset } : {}) };
  const args = renderArgs({ request, sources, output: '/tmp/output.mp4', encoder: 'path' });
  return { args, filter: args[args.indexOf('-vf') + 1] };
}

const today = [
  '-hide_banner', '-loglevel', 'error', '-nostdin', '-n',
  '-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm',
  '-i', '/tmp/input.mp4',
  '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn',
  '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '23', '-maxrate', '8M', '-bufsize', '16M',
  '-vf', "scale='trunc(min(1920,iw)/2)*2':-2", '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '128k',
  '-movflags', '+faststart', '-f', 'mp4', '/tmp/output.mp4',
];

test('transcode without a preset keeps the existing arguments', () => {
  assert.deepEqual(transcode().args, today);
});

test('each export preset fits the frame and pads instead of cropping', () => {
  const expected: Record<TranscodePresetId, string> = {
    'youtube-1080p': "scale='max(2,2*round(min(1920,1080*dar)/2))':'max(2,2*round(min(1080,1920/dar)/2))':flags=bicubic+accurate_rnd,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1",
    'vertical-1080': "scale='max(2,2*round(min(1080,1920*dar)/2))':'max(2,2*round(min(1920,1080/dar)/2))':flags=bicubic+accurate_rnd,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1",
    'square-1080': "scale='max(2,2*round(min(1080,1080*dar)/2))':'max(2,2*round(min(1080,1080/dar)/2))':flags=bicubic+accurate_rnd,pad=1080:1080:(ow-iw)/2:(oh-ih)/2,setsar=1",
  };
  for (const [preset, filter] of Object.entries(expected) as [TranscodePresetId, string][]) {
    const result = transcode(preset);
    assert.equal(result.filter, filter, preset);
    assert.deepEqual(result.args.filter((_, index) => index !== result.args.indexOf('-vf') + 1), today.filter((_, index) => index !== today.indexOf('-vf') + 1), preset + ' changes only the filter');
  }
});

test('joining clips keeps the level of mono sound', () => {
  const clips: VideoSource[] = [1, 2].map(channels => ({ id: String(channels), path: '/tmp/' + channels + '.mp4', probe: { durationMs: 1000, audioCodec: 'aac', channels } }));
  const args = renderArgs({ request: { operation: 'concat', assetIds: ['1', '2'] }, sources: clips, output: '/tmp/output.mp4', encoder: 'path' });
  const graph = args[args.indexOf('-filter_complex') + 1]!;
  assert.match(graph, /\[0:a:0\]aresample=48000,pan=stereo\|c0=c0\|c1=c0,/, 'One channel is copied to both sides.');
  assert.match(graph, /\[1:a:0\]aresample=48000,aformat=channel_layouts=stereo,/);
});

const exec = promisify(execFile);
const ffmpeg = ['-hide_banner', '-loglevel', 'error', '-nostdin'];

type PresetFrame = { width: number; height: number; left: number; top: number; contentWidth: number; contentHeight: number };

const presetFrames: Record<TranscodePresetId, PresetFrame> = {
  'youtube-1080p': { width: 1920, height: 1080, left: 240, top: 0, contentWidth: 1440, contentHeight: 1080 },
  // YUV 4:2:0 aligns the top edge to an even row, so the bottom bar is two rows taller.
  'vertical-1080': { width: 1080, height: 1920, left: 0, top: 554, contentWidth: 1080, contentHeight: 810 },
  'square-1080': { width: 1080, height: 1080, left: 0, top: 134, contentWidth: 1080, contentHeight: 810 },
};

async function assertPresetFrame(file: string, frame: PresetFrame) {
  const { width, height, left, top, contentWidth, contentHeight } = frame;
  const { stdout: metadata } = await exec('ffprobe', ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,sample_aspect_ratio', '-of', 'json', file], { timeout: 10_000 });
  assert.deepEqual(JSON.parse(metadata).streams, [{ width, height, sample_aspect_ratio: '1:1' }], file);

  const { stdout: pixels } = await exec('ffmpeg', [...ffmpeg, '-i', file, '-frames:v', '1',
    '-threads', '1', '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1'],
  { encoding: 'buffer', maxBuffer: width * height, timeout: 10_000 });
  const expected = Buffer.alloc(width * height);
  for (let row = top; row < top + contentHeight; row++) {
    const start = row * width + left;
    expected.fill(255, start, start + contentWidth);
  }
  // Threshold the decoded luma to tolerate lossy H.264 encoding while checking every pixel.
  const decoded = pixels.map(value => value >= 128 ? 255 : 0);
  assert.equal(Buffer.compare(decoded, expected), 0, file + ' has the expected white content bounds and black padding');
}

test('all export presets preserve 4:3 anamorphic content with square samples and black padding', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-presets-'));
  try {
    const source = join(directory, 'source.mp4');
    await exec('ffmpeg', [...ffmpeg, '-f', 'lavfi', '-i', 'color=white:s=720x576', '-vf', 'setsar=16/15',
      '-frames:v', '1', '-c:v', 'mpeg4', '-threads', '1', source], { timeout: 10_000 });
    for (const [preset, expected] of Object.entries(presetFrames) as [TranscodePresetId, PresetFrame][]) {
      const output = join(directory, preset + '.mp4');
      const request = { operation: 'transcode', assetId: 'source', preset } as const;
      const installer = createInstaller({ path: process.env.PATH ?? '', windows: process.platform === 'win32' });
      const { ffmpeg: command, encoder } = await selectTools({ installer, run: runProcess }, request, AbortSignal.timeout(15_000));
      const args = renderArgs({ request, sources: [{ id: 'source', path: source, probe: {} }], output, encoder });
      await exec(command, args, { timeout: 10_000 });
      await assertPresetFrame(output, expected);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('project renders and joined clips preserve anamorphic picture proportions', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-anamorphic-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'source.mp4');
  await exec('ffmpeg', [...ffmpeg, '-f', 'lavfi', '-i', 'color=white:s=720x480:r=30:d=1',
    '-vf', 'setsar=32/27', '-c:v', 'mpeg4', '-threads', '1', path], { timeout: 10_000 });
  const id = 'source';
  const sources = [id, 'second'].map(id => ({ id, path, probe: { durationMs: 1000 } }));
  const start = { value: 0, rate: 30 };
  const duration = { value: 30, rate: 30 };
  const plan: RenderPlan = { projectId: exampleId, revision: 0, preset: 'landscape-720p', fps: 30, duration,
    video: [{ kind: 'clip', assetId: id, start, sourceStart: start, duration }], audio: [], captions: [], burnCaptions: false };
  const frame = { width: 1280, height: 720, left: 0, top: 0, contentWidth: 1280, contentHeight: 720 };

  const rendered = join(directory, 'render.mp4');
  await exec('ffmpeg', [...ffmpeg, '-i', path, '-filter_complex_threads', '2', '-filter_complex', projectFilterGraph({ plan, sources }),
    '-map', '[vout]', '-map', '[aout]', '-c:v', 'mpeg4', '-threads', '1', rendered], { timeout: 10_000 });
  await assertPresetFrame(rendered, frame);

  const output = join(directory, 'concat.mp4');
  const request = { operation: 'concat', assetIds: sources.map(source => source.id) } as const;
  const installer = createInstaller({ path: process.env.PATH ?? '', windows: process.platform === 'win32' });
  const { ffmpeg: command, encoder } = await selectTools({ installer, run: runProcess }, request, AbortSignal.timeout(15_000));
  await exec(command, renderArgs({ request, sources, output, encoder }), { timeout: 10_000 });
  await assertPresetFrame(output, frame);
});

test('a square-pixel proxy preserves the display proportions of anamorphic footage', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-proxy-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'proxy.mp4');
  const request = { operation: 'proxy', assetId: 'source' } as const;
  const args = renderArgs({ request, sources, output, encoder: 'path' });
  const filter = args[args.indexOf('-vf') + 1]!;
  await exec('ffmpeg', [...ffmpeg, '-f', 'lavfi', '-i', 'color=white:s=720x576:r=30:d=1',
    '-vf', 'setsar=16/15,' + filter, '-frames:v', '1', '-c:v', 'mpeg4', '-threads', '1', output], { timeout: 10_000 });
  await assertPresetFrame(output, { width: 720, height: 540, left: 0, top: 0, contentWidth: 720, contentHeight: 540 });
});

test('a one-second trim between frames keeps all 30 frames aligned with sound', async context => {
  const dir = await mkdtemp(join(tmpdir(), 'sanaa-trim-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'source.mp4');
  const output = join(dir, 'cut.mp4');
  const options = { timeout: 15_000, env: { PATH: process.env.PATH } };
  await exec('ffmpeg', [...ffmpeg, '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=30:duration=2',
    '-f', 'lavfi', '-i', 'sine=sample_rate=48000:duration=2', '-c:v', 'libx264', '-c:a', 'aac', path], options);
  const request = { operation: 'trim', assetId: exampleId, startMs: 250, endMs: 1250 } as const;
  const input = [{ id: exampleId, path, probe: { durationMs: 2000 } }];
  await exec('ffmpeg', renderArgs({ request, sources: input, output, encoder: 'path' }), options);
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
    'stream=codec_type,start_time,duration,nb_read_frames', '-of', 'json', output], options);
  const [video, audio] = JSON.parse(stdout).streams;
  assert.deepEqual([video.codec_type, video.nb_read_frames, video.start_time, video.duration],
    ['video', '30', '0.000000', '1.000000']);
  assert.deepEqual([audio.codec_type, audio.start_time, audio.duration], ['audio', '0.000000', '1.000000']);
});

test('concat keeps the final frame duration aligned with the joined sound', async context => {
  const dir = await mkdtemp(join(tmpdir(), 'sanaa-concat-'));
  context.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'source.mp4');
  const output = join(dir, 'joined.mp4');
  const options = { timeout: 15_000, env: { PATH: process.env.PATH } };
  await exec('ffmpeg', [...ffmpeg, '-f', 'lavfi', '-i', 'color=size=160x90:rate=30:duration=2',
    '-f', 'lavfi', '-i', 'sine=sample_rate=48000:duration=2', '-c:v', 'libx264', '-c:a', 'aac', path], options);
  const clips = ['first', 'second'].map(id => ({ id, path, probe: { durationMs: 2000, audioCodec: 'aac', channels: 1 } }));
  const request = { operation: 'concat', assetIds: clips.map(clip => clip.id) } as const;
  await exec('ffmpeg', renderArgs({ request, sources: clips, output, encoder: 'path' }), options);
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_type,start_time,duration,nb_frames', '-of', 'json', output], options);
  const [video, audio] = JSON.parse(stdout).streams;
  assert.deepEqual([video.nb_frames, video.start_time, video.duration], ['120', '0.000000', '4.000000']);
  assert.deepEqual([audio.start_time, audio.duration], ['0.000000', '4.000000']);
});
