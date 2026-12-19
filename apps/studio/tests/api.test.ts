import assert from 'node:assert/strict';
import test from 'node:test';
import { voiceCaptureFailureCopy } from '@jini-ai/voice';
import { createApi } from '../src/shared/api.js';
import { createStudioSpeechBridge } from '../src/shared/assistant-speech.js';

const file = new File(['image'], 'image.png');
const incident = { ok: false, code: 'incident', message: 'Studio could not finish the request.', errorId: 'ERR-1234' };
const incidentError = { code: 'incident', message: 'Studio could not finish the request. (ERR-1234)', errorId: 'ERR-1234' };

test('malformed upload success differs from a non-JSON gateway failure', async () => {
  const malformed = createApi(async () => Response.json({ uploadId: 'bad-id' }));
  await assert.rejects(malformed.stage(file), {
    code: 'upload_invalid_response',
    message: 'Studio could not confirm the upload. Try uploading again.',
  });

  const gateway = createApi(async () => new Response('<h1>Bad gateway</h1>', { status: 502 }));
  await assert.rejects(gateway.stage(file), {
    code: 'upload_http_error', status: 502,
    message: 'The upload request failed (HTTP 502). Try uploading again.',
  });
});

test('upload failures keep the server code and incident reference', async () => {
  const api = createApi(async () => Response.json(incident, { status: 500 }));
  await assert.rejects(api.stage(file), incidentError);
});

const invalidTranscript = 'Studio received an invalid transcript. Try recording again.';
const audio = { samples: new Float32Array(12 * 8000), sampleRate: 8000 };

function speech(api: ReturnType<typeof createApi>) {
  return createStudioSpeechBridge({ api, signal: new AbortController().signal, invalidTranscript });
}

test('recordings over 12 seconds suggest a shorter recording before any upload', async () => {
  let requests = 0;
  const bridge = speech(createApi(async () => {
    requests += 1;
    return Response.json({ text: 'At the limit' });
  }));

  await assert.rejects(bridge.transcribe({ ...audio, samples: new Float32Array(audio.samples.length + 1) }), error => {
    assert.equal(voiceCaptureFailureCopy(error), 'The microphone recording is too large. Try a shorter recording.');
    assert.deepEqual({ code: (error as { code: string }).code }, { code: 'recording-too-large' });
    return true;
  });
  assert.equal(requests, 0);
  assert.deepEqual(await bridge.transcribe(audio), { text: 'At the limit', elapsedMs: 0 });
  assert.equal(requests, 1);
});

test('transcription keeps server codes and incident references and distinguishes an invalid transcript', async () => {
  const failed = speech(createApi(async () => Response.json(incident, { status: 500 })));
  await assert.rejects(failed.transcribe(audio), incidentError);

  const malformed = speech(createApi(async () => Response.json({ text: null })));
  await assert.rejects(malformed.transcribe(audio), { code: 'voice_invalid_response', message: invalidTranscript });
});

test('transcription reports the HTTP status when a gateway sends no Studio envelope', async () => {
  const gateway = speech(createApi(async () => new Response('<h1>Bad gateway</h1>', { status: 502 })));
  await assert.rejects(gateway.transcribe(audio), {
    code: 'voice_http_error', status: 502,
    message: 'The transcription request failed (HTTP 502). Try recording again.',
  });
});
