import assert from 'node:assert/strict';
import test from 'node:test';
import { probeAudio } from '../src/adapters/media/audio.js';

const probe = (stream: object, duration: string) => probeAudio({
  run: async () => JSON.stringify({ streams: [stream], format: { duration } }),
  command: 'ffprobe', path: '/tmp/input.wav', mime: 'audio/wav', signal: new AbortController().signal,
});

test('an unusable ffprobe field is dropped and the rest of the audio probe is kept', async () => {
  const stream = { codec_name: 'pcm_s16le', sample_rate: '48000', channels: 2 };
  const whole = { durationMs: 1500, audioCodec: 'pcm_s16le', sampleRate: 48_000, channels: 2 };
  assert.deepEqual(await probe(stream, '1.5'), whole);
  for (const sample_rate of ['N/A', '0']) {
    assert.deepEqual(await probe({ ...stream, sample_rate }, '1.5'), { ...whole, sampleRate: undefined });
  }
  assert.deepEqual(await probe({ ...stream, channels: 0 }, '1.5'), { ...whole, channels: undefined });
  for (const duration of ['inf', 'Infinity', 'N/A']) {
    assert.deepEqual(await probe(stream, duration), { ...whole, durationMs: undefined });
  }
});
