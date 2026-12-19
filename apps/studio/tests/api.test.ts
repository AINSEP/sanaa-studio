import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';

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

test('staging surfaces a structured refusal with its incident reference', async () => {
  const errorId = '11111111-1111-4111-8111-111111111111';
  const api = createApi(async () => Response.json({ ok: false, code: 'invalid_input', message: 'Unsupported content', errorId }, { status: 422 }));
  await assert.rejects(api.stage(new File(['content'], 'draft.png')), {
    message: 'Unsupported content (' + errorId + ')', code: 'invalid_input', errorId,
  });
});

test('staging rejects an unstructured error with the upload instructions', async () => {
  const api = createApi(async () => Response.json({ message: 'Proxy unavailable' }, { status: 502 }));
  await assert.rejects(api.stage(new File(['content'], 'draft.png')), {
    message: 'This file could not be staged. Check its format and size.',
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
