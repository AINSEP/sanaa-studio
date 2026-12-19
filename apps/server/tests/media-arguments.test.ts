import assert from 'node:assert/strict';
import test from 'node:test';
import type { JobRequest, TranscodePresetId } from '@sanaa/contracts';
import type { VideoSource } from '@sanaa/video';
import { renderArgs } from '../src/adapters/media/arguments.js';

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
    'youtube-1080p': 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1',
    'vertical-1080': 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1',
    'square-1080': 'scale=1080:1080:force_original_aspect_ratio=decrease,pad=1080:1080:(ow-iw)/2:(oh-ih)/2,setsar=1',
  };
  for (const [preset, filter] of Object.entries(expected) as [TranscodePresetId, string][]) {
    const result = transcode(preset);
    assert.equal(result.filter, filter, preset);
    assert.deepEqual(result.args.filter((_, index) => index !== result.args.indexOf('-vf') + 1), today.filter((_, index) => index !== today.indexOf('-vf') + 1), preset + ' changes only the filter');
  }
});
