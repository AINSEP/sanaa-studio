import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { buildWavHeader } from '@jini-ai/voice/macos/desktop';
import { captionPcmRate, exampleId } from '@sanaa/contracts';
import { bindVideo } from '@sanaa/video';
import { createMemoryVideo, fakeMedia } from '@sanaa/video/testing';
import { deferred } from '../../../development/test-support/deferred.js';
import { prepareCaptionMix } from '../src/adapters/media/caption-mix.js';

test('a caption job uses the current filter script option and removes its mix on cancellation', async t => {
  const directory = await mkdtemp(join('.cache', 'caption-cancel-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const started = deferred<{ wave: string; args: string[] }>();
  const queue = await bindVideo({ jobs: createMemoryVideo(), media: fakeMedia, clock: Date.now, report: error => { throw error; } });
  t.after(() => queue.service.close());
  const prepared = prepareCaptionMix({
    directory,
    installer: { discover: async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', source: 'PATH' }) },
    library: { source: async id => ({ id, path: 'source.wav', mime: 'audio/wav' }) },
  }, async request => {
    if (request.command === 'ffprobe') return JSON.stringify({
      streams: [{ codec_name: 'pcm_s16le', channels: 1 }], format: { duration: '1' },
    });
    if (request.args[0] === '-version') return 'ffmpeg version 9.1';
    const wave = request.args.at(-1)!;
    const header = buildWavHeader({ sampleRate: captionPcmRate, sampleCount: captionPcmRate });
    await writeFile(wave, Buffer.concat([header, Buffer.alloc(captionPcmRate * 2)]));
    started.resolve({ wave, args: request.args });
    return '';
  });
  const duration = { value: 30, rate: 30 };
  const start = { value: 0, rate: 30 };
  await queue.service.startCaption({
    id: exampleId, request: { operation: 'generate_captions', projectId: exampleId, revision: 0 },
    async prepare() {
      const audio = await prepared({ duration, audio: [[{ kind: 'clip', assetId: exampleId, duration, start, sourceStart: start }]] },
        new AbortController().signal);
      return work => audio.mix(work, () => new Promise((_, reject) => {
        if (work.signal.aborted) reject(work.signal.reason);
        else work.signal.addEventListener('abort', () => reject(work.signal.reason), { once: true });
      }));
    },
  });
  const { wave, args } = await started.promise;
  assert.ok((await stat(wave)).isFile());
  await queue.service.cancel(exampleId);
  await queue.service.close();
  assert.ok(args.includes('-/filter_complex'));
  assert.deepEqual(await readdir(directory), []);
  assert.equal((await queue.service.get(exampleId)).state, 'cancelled');
});
