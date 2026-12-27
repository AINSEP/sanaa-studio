import assert from 'node:assert/strict';
import test from 'node:test';
import { createVoice, maxRecordingBytes, validateWav } from '../src/adapters/voice/local.js';
import { encodeMonoWav } from '@jini-ai/voice/desktop';

const wave = Buffer.from(encodeMonoWav({ samples: new Float32Array(800), sampleRate: 8000 }));

test('voice accepts mono PCM and bounds recording size and duration', () => {
  assert.deepEqual(validateWav(wave), wave);
  assert.throws(() => validateWav(Buffer.alloc(maxRecordingBytes + 1)), /mono PCM/);
  assert.throws(() => validateWav(Buffer.from('not a wave')), /mono PCM/);
  assert.throws(() => validateWav(Buffer.from(encodeMonoWav({ samples: new Float32Array(120 * 8000 + 1), sampleRate: 8000 }))), /2 minutes/);
  assert.ok(validateWav(Buffer.from(encodeMonoWav({ samples: new Float32Array(120 * 8000), sampleRate: 8000 }))), 'Ten times the old 12 seconds.');
});

function withChunk(kind: string, payload: Buffer) {
  const chunk = Buffer.alloc(8 + payload.length + payload.length % 2);
  chunk.write(kind);
  chunk.writeUInt32LE(payload.length, 4);
  payload.copy(chunk, 8);
  const result = Buffer.concat([wave.subarray(0, 36), chunk, wave.subarray(36)]);
  result.writeUInt32LE(result.length - 8, 4);
  return result;
}

test('voice accepts padded WAV metadata from local encoders and rejects malformed chunks', () => {
  const tagged = withChunk('LIST', Buffer.from('INFOtags!'));
  assert.deepEqual(validateWav(tagged), tagged);
  assert.throws(() => validateWav(withChunk('data', Buffer.alloc(2))), /mono PCM/);
  const invalid = Buffer.from(tagged);
  invalid.writeUInt32LE(invalid.length, 40);
  assert.throws(() => validateWav(invalid), /mono PCM/);
});

test('a second recording waits its turn, and each returns only the draft text', async () => {
  let finish: (() => void) | undefined;
  const hold = new Promise<void>(resolve => { finish = resolve; });
  const voice = createVoice({ isAvailable: async () => ({ available: true }), transcribe: async ({ wavBuffer }) => {
    assert.deepEqual(wavBuffer, wave);
    await hold;
    return { text: 'Draft only', elapsedMs: 123 };
  } });
  let read = 0;
  const request = voice.transcribe(async () => wave);
  const second = voice.transcribe(async () => { read++; return wave; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(read, 0, 'The second recording is not read while the first is transcribed.');
  finish?.();
  assert.deepEqual(await request, { text: 'Draft only' });
  assert.deepEqual(await second, { text: 'Draft only' });
  await assert.rejects(voice.transcribe(async () => Buffer.alloc(0)), /mono PCM/);
  assert.deepEqual(await voice.transcribe(async () => wave), { text: 'Draft only' });
});

test('voice does not read a recording when on-device authorization is unavailable', async () => {
  const voice = createVoice();
  assert.deepEqual(await voice.status(), { available: false });
  await assert.rejects(voice.transcribe(async () => assert.fail('Read unavailable recording')), /unavailable/);
});

test('voice is available until macOS has asked, as only a transcription asks, and not once it is refused', async () => {
  const speech = (state: string) => createVoice({
    isAvailable: async () => ({ available: false, reason: 'speech-recognition-not-authorized:' + state }),
    transcribe: async () => ({ text: 'Allowed' }),
  });
  const fresh = speech('not-determined');
  assert.deepEqual(await fresh.captionStatus(), { available: true });
  assert.deepEqual(await fresh.transcribe(async () => wave), { text: 'Allowed' });
  const refused = speech('denied');
  assert.deepEqual(await refused.captionStatus(), { available: false, reason: 'permission' });
  await assert.rejects(refused.transcribe(async () => assert.fail('Read refused recording')), /unavailable/);
});
