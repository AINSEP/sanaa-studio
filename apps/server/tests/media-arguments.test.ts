import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import type { JobRequest, TranscodePresetId } from '@sanaa/contracts';
import type { VideoSource } from '@sanaa/video';
import { renderArgs } from '../src/adapters/media/arguments.js';
import { createInstaller } from '../src/adapters/media/installer.js';
import { selectTools } from '../src/adapters/media/capability.js';
import { runProcess } from '../src/adapters/media/process.js';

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
