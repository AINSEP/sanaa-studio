import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { OPENCODE_PROVIDER_KEYS } from '@jini-ai/agent-runtime/provider-env';
import { chatCall, ownerHeaders, spoken, subprocessFixture } from './fixtures/chat-host.js';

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

test('a signed-out fixture receives only the selected provider and never echoes it', { timeout: 40000 }, async t => {
  const app = await subprocessFixture('opencode');
  t.after(() => app.close());
  await writeFile(join(app.bin, 'opencode-signed-out'), '');
  await writeFile(join(app.bin, 'opencode-key-fixture'), '');
  const save = async (providerId: string, key: string) => {
    const result = await app.post(path, { providerId, values: { key } });
    assert.ok(result.ok);
  };
  await save('openai', fake);
  await save('anthropic', 'fake-unrelated-key');
  const inventory = await chatCall(app, 'chat.providers', { refresh: true });
  assert.match(JSON.stringify(inventory), /"id":"opencode"[^}]*"auth":"signed-in"/);
  const unpicked = await app.post('/api/chat', { provider: 'opencode', message: 'Reply with the fixture route.' });
  assert.match(await unpicked.text(), /Choose an OpenCode model for a saved provider/);
  const run = async () => (await app.post('/api/chat', { provider: 'opencode', model: 'openai/gpt-6.2', message: 'Reply with the fixture route.' },
    AbortSignal.timeout(12000))).text();
  const first = await run();
  assert.match(spoken(first), /fixture at \/library with openai\/gpt-6.2/, first);
  assert.doesNotMatch(first, /fake-studio|fake-unrelated/);
  await save('openai', 'fake-rejected-key');
  const rejected = await run();
  assert.match(rejected, /rejected the saved API key/);
  assert.doesNotMatch(rejected, /fake-rejected/);
});

test('multi-field forms use an isolated provider scope alongside ordinary vault entries', async t => {
  const app = await subprocessFixture('opencode');
  t.after(() => app.close());
  const ordinary = await app.host.secrets.store.add({ label: 'azure', value: 'fake-ordinary-token' });
  const input = { providerId: 'azure', values: { AZURE_RESOURCE_NAME: 'fixture', AZURE_API_KEY: 'fake-azure-token' } };
  const reply = await app.post(path, input);
  assert.deepEqual(await reply.json(), { ok: true, value: { saved: true, providerId: 'azure' } });
  assert.deepEqual(await app.host.secrets.store.list(), [ordinary]);
  const { selectedKeys } = await import('../../../packages/chat-agent/src/opencode-keys.js');
  const state = join(app.bin, '..', 'agent-state');
  const keys = await selectedKeys(state, { provider: 'opencode', model: 'azure/fixture' });
  assert.deepEqual(keys?.values, input.values);
  assert.equal(await selectedKeys(state, { provider: 'opencode', model: 'subq/fixture' }), undefined);
  assert.equal(await selectedKeys(state, { provider: 'codex', model: 'azure/fixture' }), undefined);
});
