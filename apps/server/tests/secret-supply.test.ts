import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test, { type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { deferred } from '../../../development/test-support/deferred.js';
import { secretEntry } from '../src/extensions/secrets/entry.js';
import { secretRoute } from '../src/extensions/secrets/http.js';
import type { Secrets } from '../src/extensions/secrets/tools.js';
import { json } from '../src/http/io.js';

async function secretsPage(t: TestContext, store: Partial<Secrets>) {
  const entry = secretEntry(store as Secrets);
  const server = createServer((req, res) => {
    secretRoute({ store: store as Secrets, entry }, { req, res }).catch((error: Error) => json(res, { ok: false, message: error.message }, 500));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { entry.stop(); server.close(); server.closeAllConnections(); });
  const address = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const supply = (entryId: string) => fetch(address, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'supply', entryId, value: 'made-up-value' }) });
  const asked = async () => { await setImmediate(); return entry.list()[0]!.entryId; };
  return { entry, supply, asked };
}
const saved = { id: '00000000-0000-4000-8000-000000000009', revision: 1, label: 'Example' };

test('a key that could not be written is not reported as saved', async t => {
  const failure = new Error('The key could not be written.');
  const { entry, supply, asked } = await secretsPage(t, { add: async () => { throw failure; }, replace: async () => { throw failure; } });
  for (const request of [{ action: 'add', label: 'Example' }, { action: 'replace', id: saved.id, revision: 1 }] as const) {
    const agent = assert.rejects(entry.request(request), failure);
    const reply = await supply(await asked());
    assert.equal(reply.status, 500);
    assert.deepEqual(await reply.json(), { ok: false, message: failure.message });
    await agent;
    assert.deepEqual(entry.list(), []);
  }
});

test('a key is reported as saved only after it was written', async t => {
  const written = deferred<typeof saved>();
  const { entry, supply, asked } = await secretsPage(t, { add: () => written.promise });
  const agent = entry.request({ action: 'add', label: 'Example' });
  let answered = false;
  const reply = supply(await asked()).then(response => { answered = true; return response; });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(answered, false);
  written.resolve(saved);
  assert.equal((await reply).status, 202);
  assert.deepEqual(await agent, saved);
});
