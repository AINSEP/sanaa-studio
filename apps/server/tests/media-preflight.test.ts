import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Asset, RenderPlan } from '@sanaa/contracts';
import { selectTools } from '../src/adapters/media/capability.js';
import { createNativeMedia } from '../src/adapters/media/engine.js';
import type { createInstaller } from '../src/adapters/media/installer.js';
import type { RunProcess } from '../src/adapters/media/process.js';

const probed = JSON.stringify({ streams: [{ codec_type: 'video', codec_name: 'h264', width: 64, height: 64 }], format: { duration: '2' } });

test('a render reuses the clip metadata its preflight read', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-preflight-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const probes: string[] = [];
  let renderArgs: string[] = [];
  const run: RunProcess = async ({ command, args }) => {
    if (command === 'ffprobe') { probes.push(args.at(-1)!); return probed; }
    if (args.includes('-frames:v') && args.includes('null')) return '';
    if (args.includes('-encoders')) return ' V libx264\n V h264_videotoolbox\n V libopenh264';
    if (args.includes('-filters')) return ' . loudnorm';
    if (args.includes('-version')) return 'ffmpeg version 9.1';
    renderArgs = args;
    await writeFile(args.at(-1)!, 'video');
    return '';
  };
  const installer = { discover: async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', source: 'package', openh264Library: '/verified/libopenh264.so.8' }) } as unknown as
    ReturnType<typeof createInstaller>;
  const engine = createNativeMedia({ directory, installer, library: {
    source: async id => ({ id, path: join(directory, id) }),
    updateProbe: async () => undefined,
    publish: async ({ id, probe }) => ({ id, probe }) as Asset,
  } }, { run });
  const second = { value: 1, rate: 1 }, assetId = randomUUID();
  const plan: RenderPlan = { projectId: randomUUID(), revision: 0, preset: 'landscape-720p', fps: 30, duration: second,
    video: [{ kind: 'clip', assetId, sourceStart: { value: 0, rate: 1 }, start: { value: 0, rate: 1 }, duration: second }],
    audio: [], captions: [], burnCaptions: false };
  await engine.preflight(plan);
  await engine.run({ operation: 'render', plan }, { jobId: randomUUID(), signal: new AbortController().signal, progress: () => undefined });
  assert.equal(probes.filter(path => path === join(directory, assetId)).length, 1);
  assert.ok(renderArgs.includes('-/filter_complex'), 'FFmpeg 9 loads the filter graph using the new file option.');
});

test('a caption render uses the PATH FFmpeg only when it can burn captions and encode', async () => {
  const second = { value: 1, rate: 1 };
  const plan: RenderPlan = { projectId: randomUUID(), revision: 0, preset: 'landscape-720p', fps: 30, duration: second,
    video: [{ kind: 'clip', assetId: randomUUID(), sourceStart: { value: 0, rate: 1 }, start: { value: 0, rate: 1 }, duration: second }],
    audio: [], captions: [{ startMs: 0, endMs: 500, text: 'Opening shot' }], burnCaptions: true };
  const installer = { discover: async (_signal: AbortSignal, preference?: 'PATH') => preference === 'PATH'
    ? { ffmpeg: 'path-ffmpeg', ffprobe: 'path-ffprobe', source: 'PATH' }
    : { ffmpeg: 'studio-ffmpeg', ffprobe: 'studio-ffprobe', source: 'package' } } as unknown as ReturnType<typeof createInstaller>;
  const select = (filters: string, encoders: string) => {
    const run: RunProcess = async ({ command, args }) => {
      if (command === 'studio-ffmpeg') return args.includes('-encoders') ? ' V h264_videotoolbox' : ' . loudnorm';
      return args.includes('-encoders') ? encoders : filters;
    };
    return selectTools({ installer, run, platform: 'darwin' }, { operation: 'render', plan }, new AbortController().signal);
  };

  const chosen = await select(' . subtitles', ' V libx264');
  assert.deepEqual([chosen.ffmpeg, chosen.ffprobe, chosen.source, chosen.encoder], ['path-ffmpeg', 'path-ffprobe', 'PATH', 'path']);
  await assert.rejects(select(' . subtitles', ' V mpeg4'), /lacks the subtitles filter/);
  await assert.rejects(select(' . loudnorm', ' V libx264'), /lacks the subtitles filter/);
});

test('MP4 off the Mac takes Media Foundation on Windows, else libx264 on PATH, else says what to install', async () => {
  const installer = (onPath: boolean) => ({ discover: async (_signal: AbortSignal, preference?: 'PATH') => preference !== 'PATH'
    ? { ffmpeg: 'studio-ffmpeg', ffprobe: 'studio-ffprobe', source: 'package' }
    : onPath ? { ffmpeg: 'path-ffmpeg', ffprobe: 'path-ffprobe', source: 'PATH' } : {} }) as unknown as
    ReturnType<typeof createInstaller>;
  const select = (platform: NodeJS.Platform, options: { onPath: boolean; mediaFoundation?: boolean }) => {
    const run: RunProcess = async ({ command, args }) => {
      if (args.includes('-encoders')) return command === 'path-ffmpeg' ? ' V libx264' : ' V h264_mf';
      if (!options.mediaFoundation) throw new Error('No Media Foundation on this system.');
      return '';
    };
    return selectTools({ installer: installer(options.onPath), run, platform }, { operation: 'trim', assetId: randomUUID(),
      startMs: 0, endMs: 1000 }, new AbortController().signal);
  };

  const windows = await select('win32', { onPath: true, mediaFoundation: true });
  assert.deepEqual([windows.ffmpeg, windows.encoder], ['studio-ffmpeg', 'mediafoundation']);
  for (const platform of ['win32', 'linux'] as const) {
    const computer = await select(platform, { onPath: true });
    assert.deepEqual([computer.ffmpeg, computer.encoder], ['path-ffmpeg', 'path']);
    await assert.rejects(select(platform, { onPath: false }), { code: 'unavailable', message: /libx264/ });
  }
});

test('Linux can encode with Studio’s OpenH264 package and no FFmpeg on PATH', async () => {
  const installer = { discover: async (_signal: AbortSignal, preference?: 'PATH') => {
    assert.equal(preference, undefined, 'the packaged encoder needs no PATH fallback');
    return { ffmpeg: 'studio-ffmpeg', ffprobe: 'studio-ffprobe', source: 'package', openh264Library: '/verified/libopenh264.so.8' };
  } } as unknown as ReturnType<typeof createInstaller>;
  const invocations: string[][] = [];
  const run: RunProcess = async request => {
    if (request.args.includes('-encoders')) return ' V libopenh264';
    assert.equal(request.openh264Library, '/verified/libopenh264.so.8');
    invocations.push(request.args);
    return '';
  };
  const tools = await selectTools({ installer, run, platform: 'linux' }, { operation: 'transcode', assetId: randomUUID() },
    new AbortController().signal);
  assert.equal(invocations.length, 1);
  assert.ok(invocations[0]?.includes('-frames:v'));
  assert.deepEqual([tools.ffmpeg, tools.ffprobe, tools.source, tools.encoder], ['studio-ffmpeg', 'studio-ffprobe', 'package', 'openh264']);
});
