import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createBrowserObservabilityPort } from '@jini-ai/observability';
import { createObservabilityClient } from '@jini-ai/observability/client';
import { outcome, pageEventsPath, refuse } from '@sanaa/contracts';
import { localTracePath, openTrace } from '@sanaa/trace-sqlite';
import { observabilityRoutes } from '../src/adapters/jini/observability.js';
import { pageEventsHandler } from '../src/adapters/jini/page-events.js';
import { compose } from '../src/composition/index.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { operation } from '../src/errors.js';
import { route } from '../src/http/router.js';

test('page timings and errors reach the local trace only after the normal access checks', async context => {
  const root = await mkdtemp(join(tmpdir(), 'studio-page-events-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const path = localTracePath(root);
  const trace = await openTrace({ settings: { path, scenario: 'page-test', commit: 'fixture', local: true } });
  assert.ok(trace?.local);
  const diagnostics = observabilityRoutes(trace.local);
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, trace: trace.local, observability: trace.observability });
  const ownerSession = createOwnerSession();
  const pageEvents = pageEventsHandler(trace, host.usage);
  let verifyUsage!: () => void;
  let address = '';
  const server = createServer((req, res) => {
    void route({ host, ownerSession, address, access: localAccessPolicy, studio: root, mcpToken: '', diagnostics, pageEvents }, req, res);
  });
  try {
    await host.settings.setLocalAccess('locked');
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    address = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    assert.equal((await fetch(address + '/api/missing', { headers: { cookie: ownerSession.desktopCookie() } })).status, 404);
    await operation(host.errors, { name: 'fixture.read', work: async () => refuse('conflict', 'Fixture changed.') });
    await host.dispatcher.call({ id: 'studio.navigate', input: {} }, 'owner');
    await host.dispatcher.call({ id: 'fixture.unknown', input: {} }, 'owner');
    await checkIngress(address, ownerSession.desktopCookie());
    verifyUsage = await checkUsage(address, ownerSession.desktopCookie());
  } finally {
    server.close();
    server.closeAllConnections();
    await host.close();
    await trace.close();
  }
  assertTrace(path);
  verifyUsage();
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
    const failures = db.prepare('SELECT name, message, outcome FROM spans JOIN errors USING (span_id) WHERE failed = 1').all();
    const recorded = (name: string, reason: RegExp) => failures.some(row => row.name === name && reason.test(String(row.message)));
    assert.ok(recorded('http.request', /invalid_input/));
    assert.ok(recorded('http.request', /403/));
    assert.ok(recorded('http.request', /not_found|404/));
    assert.ok(recorded('studio.navigate', /invalid_input/));
    assert.ok(recorded('tool.call', /not_found/));
    assert.ok(recorded('fixture.read', /conflict/));
    assert.equal(failures.find(row => row.name === 'fixture.read')?.outcome, 'failed');
    const errors = db.prepare("SELECT message, attributes FROM errors WHERE operation = 'window.error'").all();
    assert.equal(errors.length, 1);
    assert.equal(errors[0]?.message, 'Window error');
    assert.match(String(errors[0]?.attributes), /\/canvas\/:slug/);
    const spans = db.prepare("SELECT ended_at - started_at AS duration FROM spans WHERE name = '/canvas/:slug' AND kind = 'view'").all();
    assert.equal(spans.length, 1);
    assert.equal(spans[0]?.duration, 24);
  } finally { db.close(); }
}

async function checkUsage(address: string, cookie: string) {
  const headers = { cookie, origin: address, 'content-type': 'application/json' };
  const view = (name: string) => ({ type: 'finished', input: { kind: 'view', name, attributes: { page: name } },
    outcome: { outcome: 'ready', failed: false }, timing: { startedAt: Date.now(), durationMs: 1 } });
  const localFetch: typeof fetch = (url, init) => fetch(url, { ...init, headers });
  const invalid = await localFetch(address + '/api/tools/call', { method: 'POST',
    body: JSON.stringify({ id: 'studio.navigate', input: {} }) });
  assert.equal(invalid.status, 200);
  assert.equal(outcome.parse(await invalid.json()).ok, false);
  const browser = createBrowserObservabilityPort({ path: address + pageEventsPath }, { fetch: localFetch });
  try {
    browser.recordFinished?.({ kind: 'view', name: '/video', attributes: { page: '/video' },
      outcome: 'ready', failed: false, startedAt: Date.now(), durationMs: 1 });
    await browser.flush();
  } finally { browser.dispose(); }
  const library = view('/library');
  const response = await fetch(address + pageEventsPath, { method: 'POST', headers, body: JSON.stringify([
    library, view('/modules/lightcraft/develop'), view('/modules/private/draft'), view('/unknown'), { ...library, extra: 'private' }, { ...library, type: 'unknown' },
    { ...library, input: { ...library.input, attributes: { page: '/library', extra: 'private' } } },
    { type: 'page_paint', paint: { page: '/library', firstContentMs: 1, largestContentMs: null,
      firstByteMs: null, interactionDelayMs: null, layoutShift: null } },
  ]) });
  assert.equal(response.status, 200, await response.text());
  const client = createObservabilityClient({ baseUrl: address + '/api/observability', fetch: localFetch }, { clear: true });
  const report = await client.readProductUsage?.({});
  return () => assert.deepEqual(report?.rows.map(({ name, count }) => [name, count]), [
    ['app_started', 1], ['screen_opened.canvas', 1], ['screen_opened.library', 1], ['screen_opened.module.lightcraft.develop', 1], ['screen_opened.video', 1],
  ]);
}
