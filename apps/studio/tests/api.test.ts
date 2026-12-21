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

test('staging preserves the upload bytes and routes font files separately from media', async () => {
  const uploadId = '11111111-1111-4111-8111-111111111111';
  const file = new File(['original bytes'], 'Poster #1.png');
  const requests: unknown[] = [];
  const api = createApi(async (url, init) => {
    requests.push({ url, ...init });
    return Response.json({ uploadId, internal: 'ignored' });
  });
  assert.deepEqual(await api.stage(file), { uploadId });
  assert.deepEqual(await api.stage(file, { kind: 'font' }), { uploadId });
  const request = { method: 'POST', body: file, credentials: 'same-origin' };
  assert.deepEqual(requests, [
    { url: '/api/uploads?name=Poster+%231.png', ...request },
    { url: '/api/uploads/font', ...request },
  ]);
});

test('staging reports the HTTP status for a JSON error that is not a Studio envelope', async () => {
  const api = createApi(async () => Response.json({ message: 'Proxy unavailable' }, { status: 502 }));
  await assert.rejects(api.stage(new File(['content'], 'draft.png')), {
    code: 'upload_http_error', status: 502,
    message: 'The upload request failed (HTTP 502). Try uploading again.',
  });
});

test('asset previews refuse unavailable or non-raster responses before reading bytes', async () => {
  const responses = [new Response(null, { status: 404 }), new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })];
  const api = createApi(async url => {
    assert.equal(url, '/api/assets/client%2Flogo');
    return responses.shift() ?? assert.fail('Unexpected asset request');
  });
  await assert.rejects(api.assetData('client/logo'), { message: 'The library image is unavailable.' });
  await assert.rejects(api.assetData('client/logo'), { message: 'The library file is not an image.' });
});
