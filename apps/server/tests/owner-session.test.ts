import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { outcome } from '@sanaa/contracts';
import { compose } from '../src/composition/index.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

const mcpToken = 'a'.repeat(64);
const agent = { authorization: 'Bearer ' + mcpToken, 'x-sanaa-request': 'studio' };
const callPath = '/api/tools/call';

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-owner-'));
  await writeFile(join(root, 'index.html'), '<title>Sanaa Studio</title>');
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  let now = 0;
  const ownerSession = createOwnerSession(() => now);
  let address = '';
  const server = createServer((req, res) => { void route({ address, host, ownerSession, mcpToken, studio: root }, req, res); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  return {
    address, host, pairingLink: () => ownerSession.pairingLink(address), expire: () => { now += 120_000; },
    async close() {
      server.close();
      server.closeAllConnections();
      await host.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test('the retired session request and the agent credential never authorize an owner route', async () => {
  const app = await fixture();
  try {
    const old = await fetch(app.address + '/api/session', { headers: { 'x-sanaa-session': 'studio' } });
    assert.equal(old.status, 403);
    assert.equal(old.headers.get('set-cookie'), null);
    assert.ok(!Object.hasOwn(await old.json(), 'token'));
    const read = ['/api/navigation', '/api/registry', '/api/tools/catalog', '/api/voice', '/api/job-events/fixture', '/api/assets/fixture'];
    const write = [callPath, '/api/tools/agent', '/api/chat', '/api/uploads', '/api/uploads/font'];
    for (const path of read) assert.equal((await fetch(app.address + path, { headers: agent })).status, 403, path);
    for (const path of write) assert.equal((await fetch(app.address + path, { method: 'POST', headers: agent })).status, 403, path);
  } finally { await app.close(); }
});

test('pairing expires, is single-use and lets a browser owner review an external write', async () => {
  const app = await fixture();
  try {
    const expired = app.pairingLink();
    app.expire();
    assert.equal((await pair(expired)).status, 403);
    const link = app.pairingLink();
    const paired = await pair(link);
    assert.equal(paired.status, 303);
    assert.equal(paired.headers.get('location'), '/');
    assert.equal(paired.headers.get('cache-control'), 'no-store');
    const setCookie = paired.headers.get('set-cookie');
    assert.ok(setCookie);
    const [cookie, ...flags] = setCookie.split('; ');
    assert.match(cookie!, /^sanaa_owner=[0-9a-f]{64}$/);
    assert.deepEqual(flags.sort(), ['HttpOnly', 'Path=/', 'SameSite=Strict']);
    assert.equal(await paired.text(), '');
    const replay = await pair(link);
    assert.equal(replay.status, 403);
    assert.equal(replay.headers.get('set-cookie'), null);
    const studio = await fetch(app.address + '/', { headers: { cookie: cookie! } });
    assert.equal(studio.status, 200);
    assert.match(await studio.text(), /Sanaa Studio/);
    await approveWrite(app, cookie!);
  } finally { await app.close(); }
});

function pair(link: string) { return fetch(link, { redirect: 'manual' }); }

async function approveWrite(app: Awaited<ReturnType<typeof fixture>>, cookie: string) {
  const action = { id: 'studio.navigate', input: { route: '/canvas' } };
  const refused = await app.host.dispatcher.call(action, 'agent', { requireWriteApproval: true });
  assert.ok(!refused.ok && refused.code === 'approval_required');
  const [card] = app.host.approvals.list();
  assert.ok(card);
  const post = (headers: HeadersInit) => fetch(app.address + callPath, {
    method: 'POST', headers, body: JSON.stringify({ ...action, approval: card.id }),
  });
  assert.equal((await post(agent)).status, 403, 'The agent key cannot consume the approval.');
  assert.equal((await post({ cookie })).status, 403, 'A cookie alone cannot authorize a write without the page request marker.');
  assert.equal((await post({ cookie, 'x-sanaa-request': 'studio', origin: 'https://example.invalid' })).status, 403);
  const accepted = await post({ cookie, 'sec-fetch-site': 'same-origin' });
  assert.ok(outcome.parse(await accepted.json()).ok);
  assert.equal(app.host.navigation().route, '/canvas');
}
