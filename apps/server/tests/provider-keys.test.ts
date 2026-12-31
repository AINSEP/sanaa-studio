import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { OPENCODE_PROVIDER_KEYS } from '@jini-ai/agent-runtime/provider-env';
import { ownerHeaders, subprocessFixture } from './fixtures/chat-host.js';

const path = '/api/opencode/keys';
const fake = 'fake-studio-test-value-only';

test('only the owner can submit a Jini key card, and saved keys never appear in metadata', async t => {
  const app = await subprocessFixture('opencode');
  t.after(() => app.close());
  const catalog = async () => (await fetch(app.address + path, { headers: ownerHeaders })).json() as Promise<{
    ok: boolean; value: { providers: { providerId: string; saved: boolean }[] };
  }>;
  const first = await catalog();
  assert.ok(first.ok);
  assert.deepEqual(first.value.providers.map(p => p.providerId).sort(), OPENCODE_PROVIDER_KEYS.map(p => p.providerId).sort());
  assert.equal(first.value.providers.find(p => p.providerId === 'openai')?.saved, false);
  const save = { providerId: 'openai', values: { key: fake } };
  const denied = await fetch(app.address + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(save) });
  assert.ok(!denied.ok);
  assert.equal((await app.post(path, { ...save, providerId: 'unknown-provider' })).ok, false);
  const invalid = await app.post(path, { ...save, values: { key: fake + '\nsecond-line' } });
  assert.ok(!invalid.ok);
  assert.doesNotMatch(await invalid.text(), /fake-studio/);
  const result = await app.post(path, save);
  assert.deepEqual(await result.json(), { ok: true, value: { saved: true, providerId: 'openai' } });
  const current = await catalog();
  assert.equal(current.value.providers.find(p => p.providerId === 'openai')?.saved, true);
  assert.doesNotMatch(JSON.stringify(current), /fake-studio/);
  assert.deepEqual(await app.host.secrets.store.list(), []);
  assert.equal((await readFile(join(app.bin, '..', 'secrets.sqlite'))).includes(fake), false);
  assert.ok(!app.host.tools.catalog().some(tool => tool.id.includes('provider_key')));
});
