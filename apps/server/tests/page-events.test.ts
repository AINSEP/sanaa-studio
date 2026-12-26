import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { pageEventsPath } from '@sanaa/contracts';
import { localTracePath, openTrace } from '@sanaa/trace-sqlite';
import { pageEventsHandler } from '../src/adapters/jini/page-events.js';
import { compose } from '../src/composition/index.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

test('page timings and errors reach the local trace only after the normal access checks', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-page-events-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const path = localTracePath(root);
  const trace = await openTrace({ settings: { path, scenario: 'page-test', commit: 'fixture', local: true } });
  assert.ok(trace);
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, observability: trace.observability });
  const ownerSession = createOwnerSession();
  const pageEvents = pageEventsHandler(trace);
  let address = '';
  const server = createServer((req, res) => {
    void route({ host, ownerSession, address, access: localAccessPolicy, studio: root, mcpToken: '', pageEvents }, req, res);
  });
  try {
    await host.settings.setLocalAccess('locked');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    address = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    await checkIngress(address, ownerSession.desktopCookie());
  } finally {
    server.close();
    server.closeAllConnections();
    await host.close();
    await trace.close();
  }
  assertTrace(path);
});

async function checkIngress(address: string, cookie: string) {
  const post = (headers: Record<string, string>) => fetch(address + pageEventsPath, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify([
      { type: 'error', error: { message: 'Window error' }, context: { operation: 'window.error', attributes: { page: '/canvas/:slug' } } },
      { type: 'finished', input: { kind: 'view', name: '/canvas/:slug', attributes: { page: '/canvas/:slug' } },
        outcome: { outcome: 'ready', failed: false }, timing: { startedAt: Date.now(), durationMs: 24 } },
    ]),
  });
  assert.equal((await post({})).status, 403);
  assert.equal((await post({ cookie, origin: 'https://foreign.invalid' })).status, 403);
  const accepted = await post({ cookie, origin: address });
  assert.equal(accepted.status, 200, await accepted.text());
}

function assertTrace(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const errors = db.prepare("SELECT message, attributes FROM errors WHERE operation = 'window.error'").all();
    assert.equal(errors.length, 1);
    assert.equal(errors[0]?.message, 'Window error');
    assert.match(String(errors[0]?.attributes), /\/canvas\/:slug/);
    const spans = db.prepare("SELECT ended_at - started_at AS duration FROM spans WHERE name = '/canvas/:slug' AND kind = 'view'").all();
    assert.equal(spans.length, 1);
    assert.equal(spans[0]?.duration, 24);
  } finally { db.close(); }
}
