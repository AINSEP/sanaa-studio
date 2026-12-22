import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { Asset, RenderPlan } from '@sanaa/contracts';
import { createNativeMedia } from '../src/adapters/media/engine.js';
import type { createInstaller } from '../src/adapters/media/installer.js';
import type { RunProcess } from '../src/adapters/media/process.js';

const probed = JSON.stringify({ streams: [{ codec_type: 'video', codec_name: 'h264', width: 64, height: 64 }], format: { duration: '2' } });

test('a render reuses the clip metadata its preflight read', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'sanaa-preflight-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const probes: string[] = [];
  const run: RunProcess = async ({ command, args }) => {
    if (command === 'ffprobe') { probes.push(args.at(-1)!); return probed; }
    if (args.includes('-encoders')) return ' V libx264\n V h264_videotoolbox';
    if (args.includes('-filters')) return ' . loudnorm';
    await writeFile(args.at(-1)!, 'video');
    return '';
  };
  const installer = { discover: async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', source: 'package' }) } as unknown as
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
});
