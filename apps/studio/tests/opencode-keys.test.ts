import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';
import { openCodeKeys } from '../src/sections/opencode/index.js';

test('the owner client sends multi-field values directly and projects only safe results', async () => {
  const values = { AZURE_RESOURCE_NAME: 'fixture', AZURE_API_KEY: 'fake-studio-value' };
  const calls: unknown[] = [];
  const api = createApi(async (url, options) => {
    calls.push([url, options?.credentials, options?.body]);
    const value = options?.body ? { saved: true, providerId: 'azure', values } : { providers: [], values };
    return Response.json({ ok: true, value });
  });
  const keys = openCodeKeys(api);
  assert.deepEqual(await keys.list(), { ok: true, value: { providers: [] } });
  assert.deepEqual(await keys.save('azure', values), { ok: true, value: { saved: true, providerId: 'azure' } });
  assert.deepEqual(calls, [['/api/opencode/keys', 'same-origin', undefined],
    ['/api/opencode/keys', 'same-origin', JSON.stringify({ providerId: 'azure', values })]]);
});
