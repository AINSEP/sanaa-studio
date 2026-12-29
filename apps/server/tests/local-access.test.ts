import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { z } from 'zod';
import { failure, outcome, type LocalAccessMode } from '@sanaa/contracts';
import { compose } from '../src/composition/index.js';
import { localAccessPolicy } from '../src/http/access.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

const mcpToken = 'a'.repeat(64);
const bearer = { authorization: 'Bearer ' + mcpToken };
const read = { id: 'settings.local_access.get', input: {} };
const change = (localAccess: LocalAccessMode) => ({ id: 'settings.local_access.set', input: { localAccess } });

function hostAt(root: string) {
  return compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
}

async function fixture(context: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-access-'));
  context.after(() => rm(root, { recursive: true, force: true }));
  const host = await hostAt(root);
  let now = 0;
  const ownerSession = createOwnerSession(() => now);
  let address = '';
  const server = createServer((req, res) => {
    void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken, studio: root }, req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  return { root, address, port: bound.port, host, cookie: { cookie: ownerSession.desktopCookie() },
    pairingLink: () => ownerSession.pairingLink(address), expire: () => { now += 120_000; },
    async close() { server.close(); server.closeAllConnections(); await host.close(); } };
}

function post(address: string, request: unknown, headers: Record<string, string> = {}) {
  return fetch(address + '/api/tools/call', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(request) });
}

function mcp(address: string, headers: Record<string, string> = {}) {
  return fetch(address + '/mcp', {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
}

test('open mode accepts local JSON and MCP requests without origin headers or credentials', async context => {
  const app = await fixture(context);
  context.after(app.close);
  const response = await post(app.address, read);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, value: { localAccess: 'open' } });
  assert.equal(response.headers.get('set-cookie'), null);
  const forwarded = await post(app.address, read, { 'x-forwarded-host': 'example.invalid', 'x-forwarded-proto': 'https' });
  assert.equal(forwarded.status, 401);
  assert.deepEqual(await forwarded.json(), { ok: false, code: 'DIRECT_LOCAL_REQUIRED',
    message: 'Access without a credential requires a direct connection from this computer. Sign in or use the launch token.' });
  const authenticated = await post(app.address, read, { ...app.cookie, 'x-forwarded-host': 'example.invalid' });
  assert.equal(authenticated.status, 200, 'Forwarded headers do not override Host or the app origin.');
  assert.equal((await mcp(app.address)).status, 200);
});

for (const mode of ['open', 'locked'] as const) test(mode + ' rejects foreign sites and non-JSON tool writes', async context => {
  const app = await fixture(context);
  context.after(app.close);
  if (mode === 'locked') await app.host.settings.setLocalAccess(mode);
  const foreignHeaders: Record<string, string>[] = [
    { origin: 'https://example.invalid' }, { origin: 'null' }, { origin: '' },
    { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { 'sec-fetch-site': '' },
  ];
  for (const headers of foreignHeaders) {
    await refusedSite(() => post(app.address, read, { ...app.cookie, ...headers }));
    await refusedSite(() => mcp(app.address, { ...bearer, ...headers }));
    await refusedSite(() => fetch(app.address + '/api/uploads/font', { method: 'POST', headers: { ...app.cookie, ...headers } }));
  }
  const trusted = await post(app.address, read, { ...app.cookie, origin: app.address, 'sec-fetch-site': 'same-origin' });
  assert.equal(trusted.status, 200);
  assert.equal((await post(app.address, read, { ...app.cookie, 'content-type': 'text/plain' })).status, 415);
  assert.equal((await mcp(app.address, { ...bearer, 'content-type': 'text/plain' })).status, 415);
  assert.equal((await fetch(app.address + '/api/health', { method: 'OPTIONS', headers: { 'access-control-request-private-network': 'true' } })).headers.get('access-control-allow-private-network'), null);
});

async function refusedSite(request: () => Promise<Response>) {
  const reply = await request();
  assert.equal(reply.status, 403);
  assert.equal(reply.headers.get('access-control-allow-origin'), null);
  assert.equal(reply.headers.get('access-control-allow-private-network'), null);
  await reply.body?.cancel();
}

test('only a single exact Host is accepted and the server declines upgrades', async context => {
  const app = await fixture(context);
  context.after(app.close);
  const host = new URL(app.address).host;
  const exact = 'Host: ' + host;
  assert.match(await raw(app.port, [exact]), /^HTTP\/1\.1 200/);
  assert.match(await raw(app.port, []), /^HTTP\/1\.1 (400|403)/);
  assert.match(await raw(app.port, ['Host: localhost:' + app.port, 'X-Forwarded-Host: ' + host]), /^HTTP\/1\.1 403/);
  assert.match(await raw(app.port, [exact, exact]), /^HTTP\/1\.1 403/);
  const upgraded = await raw(app.port, [exact, 'Connection: Upgrade', 'Upgrade: websocket', 'Origin: https://example.invalid']);
  assert.match(upgraded, /^(?:$|HTTP\/1\.1 403)/);
});

async function raw(port: number, headers: string[]) {
  const socket = connect(port, '127.0.0.1');
  const closed = once(socket, 'close');
  socket.setEncoding('utf8');
  socket.setTimeout(5000, () => socket.destroy(new Error('Timed out reading the loopback reply.')));
  let reply = '';
  socket.on('data', chunk => {
    reply += String(chunk);
    if (reply.includes('\r\n')) socket.destroy();
  });
  const connection = headers.some(header => header.startsWith('Connection:')) ? [] : ['Connection: close'];
  socket.write(['GET /api/health HTTP/1.1', ...headers, ...connection, '', ''].join('\r\n'));
  await closed;
  return reply;
}

test('open access treats unpaired tool calls as agent calls and reserves decisions for the owner session', async context => {
  const app = await fixture(context);
  context.after(app.close);
  await writeFile(join(app.root, 'index.html'), '<!doctype html>');
  const page = await fetch(app.address + '/library');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('set-cookie'), null);
  assert.equal((await post(app.address, read)).status, 200);
  const send = { id: 'chat.send', input: { message: 'Describe chat history.' } };
  assert.match(await (await post(app.address, send)).text(), /approval_required/);
  const [card] = app.host.approvals.list();
  assert.ok(card);
  const respond = { id: 'chat.approval.respond', input: { id: card.id, approve: false } };
  const fresh = await post(app.address, respond, bearer);
  assert.deepEqual(await fresh.json(), {
    ok: false, code: 'approval_self_response', message: 'Reload Studio to review approvals.',
  });
  const replay = { ...send, approval: card.id };
  assert.equal((await post(app.address, replay)).status, 403);
  assert.equal(app.host.approvals.list()[0]?.id, card.id);
  assert.ok(outcome.parse(await (await post(app.address, replay, app.cookie)).json()).ok);
  assert.equal(app.host.approvals.list().length, 0);
});

test('an unpaired call can lock local access and only a paired shell can read the token', async context => {
  const app = await fixture(context);
  context.after(app.close);
  assert.equal((await fetch(app.pairingLink(), { redirect: 'manual' })).status, 404);
  const switched = await post(app.address, change('locked'));
  assert.deepEqual(await switched.json(), { ok: true, value: { localAccess: 'locked' } });
  assert.equal(switched.headers.get('set-cookie'), null);
  assert.equal((await post(app.address, read)).status, 403);
  assert.equal((await post(app.address, read, bearer)).status, 403);
  assert.equal((await mcp(app.address)).status, 401);
  assert.equal((await mcp(app.address, bearer)).status, 200);
  const tokenPath = app.address + '/api/local-access/token';
  assert.equal((await fetch(tokenPath)).status, 403);
  assert.deepEqual(await (await fetch(tokenPath, { headers: app.cookie })).json(), { token: mcpToken });
});

test('a locked browser can recover using a single-use expiring link', async context => {
  const app = await fixture(context);
  context.after(app.close);
  await app.host.settings.setLocalAccess('locked');
  const pair = (link: string) => fetch(link, { redirect: 'manual' });
  const expired = app.pairingLink();
  app.expire();
  assert.equal((await pair(expired)).status, 403);
  const link = app.pairingLink();
  const recovery = await pair(link);
  assert.equal(recovery.status, 303);
  assert.equal(recovery.headers.get('location'), '/');
  assert.ok(recovery.headers.get('set-cookie')?.startsWith(app.cookie.cookie + ';'));
  assert.equal((await pair(link)).status, 403);
});

test('the agent can lock and reopen local access, and reopening shows the owner an approval card', async context => {
  const app = await fixture(context);
  context.after(app.close);
  const dispatch = app.host.dispatcher.call;
  assert.ok((await dispatch(change('locked'), 'agent')).ok);
  assert.deepEqual(await dispatch(read, 'agent'), { ok: true, value: { localAccess: 'locked' } });
  const request = change('open');
  const requested = await dispatch(request, 'agent');
  assert.ok(!requested.ok && requested.code === 'approval_required');
  const [card] = app.host.approvals.list();
  assert.ok(card);
  assert.deepEqual(card.subject, { sentence: 'Let apps on this computer reach Studio without a token?', values: {}, complete: true });
  const approval = { ...request, approval: card.id };
  const replay = await dispatch(approval, 'agent');
  assert.ok(!replay.ok && replay.code === 'approval_required');
  assert.equal(await app.host.settings.localAccess(), 'locked');
  const unpaired = await post(app.address, approval, bearer);
  assert.equal(unpaired.status, 403);
  assert.ok(outcome.parse(await (await post(app.address, approval, app.cookie)).json()).ok);
  assert.equal(await app.host.settings.localAccess(), 'open');
  assert.equal((await post(app.address, read)).status, 200);
});

test('an on-disk open setting cannot clear a lock, including after restart', async context => {
  const app = await fixture(context);
  try {
    assert.ok((await app.host.dispatcher.call(change('locked'), 'owner')).ok);
    updateModeOnDisk(app.root);
    assert.equal(await app.host.settings.localAccess(), 'locked');
    assert.equal((await post(app.address, read)).status, 403);
  } finally { await app.close(); }
  const host = await hostAt(app.root);
  try {
    assert.equal((await host.settings.read()).localAccess, 'locked');
    const refused = await host.dispatcher.call(change('open'), 'owner');
    assert.ok(!refused.ok && refused.code === 'approval_required');
    const [card] = host.approvals.list();
    assert.ok(card);
    assert.ok((await host.dispatcher.call({ ...change('open'), approval: card.id }, 'owner')).ok);
    assert.equal(await host.settings.localAccess(), 'open');
  } finally { await host.close(); }
});

function updateModeOnDisk(root: string) {
  using db = new DatabaseSync(join(root, 'studio.sqlite'));
  const updated = db.prepare('UPDATE studio_settings SET value_json = ? WHERE key = ?').run(JSON.stringify('open'), 'localAccess');
  assert.equal(updated.changes, 1);
}

test('another site may link to a Studio page, and nothing else', async context => {
  const app = await fixture(context);
  context.after(app.close);
  await writeFile(join(app.root, 'index.html'), '<!doctype html>');
  const visit = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
  const status = (path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<number>((resolve, reject) => {
    request(app.address + path, { method, headers: { ...visit, ...headers } }, reply => { reply.resume(); resolve(reply.statusCode!); })
      .on('error', reject).end();
  });
  for (const path of ['/', '/canvas', '/modules']) assert.equal(await status(path), 200, path);
  assert.equal(await status('/canvas', { 'sec-fetch-site': 'same-site' }), 200);
  for (const path of ['/api/health', '/api/registry', '/mcp', '/editors/photocraft/', '/api/../api/health']) assert.equal(await status(path), 403, path);
  const disguised: Record<string, string>[] = [{ 'sec-fetch-dest': 'iframe' }, { 'sec-fetch-mode': 'no-cors' }, { origin: 'https://example.invalid' }, { host: 'example.invalid' }];
  for (const headers of disguised) {
    assert.notEqual(await status('/', headers), 200, JSON.stringify(headers));
  }
  assert.equal(await status('/', {}, 'POST'), 403);
});

test('a refused page navigation gets readable text without starting an owner session', async context => {
  const app = await fixture(context);
  context.after(app.close);
  const headers = {
    origin: 'https://example.invalid',
    'sec-fetch-site': 'cross-site',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
  };
  const page = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    request(app.address + '/library', { headers }, resolve).on('error', reject).end();
  });
  const chunks: Buffer[] = [];
  for await (const chunk of page) chunks.push(chunk);
  assert.equal(page.statusCode, 403);
  assert.match(page.headers['content-type'] ?? '', /^text\/plain/);
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.equal(page.headers['set-cookie'], undefined);
  assert.match(Buffer.concat(chunks).toString(), /Open Studio directly from the launcher/);

  const api = await fetch(app.address + '/api/health', { headers });
  assert.equal(api.status, 403);
  assert.deepEqual(await api.json(), { ok: false, code: 'unavailable', message: 'This request must come from the local Studio origin.' });
});

test('opening or reloading a page starts the owner session only while access is open', async context => {
  const app = await fixture(context);
  context.after(app.close);
  await writeFile(join(app.root, 'index.html'), '<!doctype html>');
  const reload = { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
  const cookie = (path: string, headers: Record<string, string>) => new Promise<string | undefined>((done, fail) => {
    request(app.address + path, { headers }, res => { res.resume(); done(res.headers['set-cookie']?.[0]); }).on('error', fail).end();
  });
  const expected = app.cookie.cookie + '; HttpOnly; SameSite=Strict; Path=/';
  // Safari and script reloads send no Sec-Fetch-User.
  assert.equal(await cookie('/library', reload), expected);
  assert.equal(await cookie('/library', { ...reload, 'sec-fetch-site': 'none', 'sec-fetch-user': '?1' }), expected);
  for (const headers of [{ ...reload, 'sec-fetch-dest': 'iframe' }, { ...reload, 'sec-fetch-mode': 'cors' }, { ...reload, ...bearer },
    { ...reload, 'x-forwarded-host': 'example.invalid' }]) assert.equal(await cookie('/library', headers), undefined);
  assert.equal((await post(app.address, change('locked'))).status, 200);
  assert.equal(await cookie('/library', reload), undefined);
});

const secretReply = z.strictObject({ ok: z.literal(true), value: z.strictObject({ id: z.uuid(), label: z.string(), revision: z.number() }) });

test('secret values stay out of owner responses and agent inventory', async context => {
  const app = await fixture(context);
  context.after(app.close);
  const first = 'fixture-value-alpha';
  const second = 'fixture-value-beta';
  const send = (input: unknown, headers: Record<string, string> = {}) => fetch(app.address + '/api/secrets', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(input),
  });
  const create = { action: 'add', label: 'Example service', value: first };
  const anonymous = await send(create, bearer);
  failure.parse(await anonymous.json());
  const added = await send(create, app.cookie);
  const result = secretReply.parse(await added.json());
  const { id, revision } = result.value;
  assert.deepEqual(result.value, { id, revision, label: create.label });
  const changed = { action: 'replace', id, revision, value: second };
  const replaced = await send(changed, app.cookie);
  const replacement = secretReply.parse(await replaced.json());
  assert.deepEqual(replacement.value, { id, revision: revision + 1, label: create.label });
  assert.equal((await send(changed, app.cookie)).status, 409);
  const listed = await post(app.address, { id: 'secrets.list', input: {} });
  assert.deepEqual(await listed.json(), { ok: true, value: [replacement.value] });
  const db = new DatabaseSync(join(app.root, 'secrets.sqlite'), { readOnly: true });
  try {
    const row = db.prepare('SELECT * FROM secrets_vault WHERE id = ?').get(id);
    assert.ok(row?.sealed_ciphertext);
    assert.doesNotMatch(JSON.stringify(row), /fixture-value-(alpha|beta)/);
    assert.equal(row.last4, null);
  } finally { db.close(); }
  const target = { id, revision: replacement.value.revision };
  const pending = await post(app.address, { id: 'secrets.remove', input: target }, app.cookie);
  assert.equal(failure.parse(await pending.json()).code, 'approval_required');
  const [card] = app.host.approvals.list('owner');
  assert.ok(card);
  assert.deepEqual(card.input, target);
  await app.host.approvals.respond({ id: card.id, approve: true }, 'owner');
  const removed = await post(app.address, { id: 'secrets.remove', input: target, approval: card.id }, app.cookie);
  assert.deepEqual(await removed.json(), { ok: true, value: { removed: true } });
});

const entryReply = z.object({ ok: z.literal(true), value: z.array(z.object({ entryId: z.uuid() })) });

async function pendingSecret(app: Awaited<ReturnType<typeof fixture>>) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const response = await fetch(app.address + '/api/secrets', { headers: app.cookie });
    const [request] = entryReply.parse(await response.json()).value;
    if (request) return request.entryId;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error('Expected a credential request for the owner.');
}

test('an agent can request add and replace while only the owner can supply the secret', async context => {
  const app = await fixture(context);
  context.after(app.close);
  const submit = (entryId: string, headers: Record<string, string>) => fetch(app.address + '/api/secrets', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ action: 'supply', entryId, value: 'private-test-value' }),
  });
  const added = app.host.dispatcher.call({ id: 'secrets.add', input: { label: 'Agent request' } }, 'agent');
  const entryId = await pendingSecret(app);
  failure.parse(await (await submit(entryId, bearer)).json());
  assert.equal((await submit(entryId, app.cookie)).status, 202);
  const { value: first } = secretReply.parse(await added);
  assert.deepEqual(first, { id: first.id, revision: 1, label: 'Agent request' });
  assert.equal((await submit(entryId, app.cookie)).status, 404);

  const replacement = app.host.dispatcher.call({ id: 'secrets.replace', input: { id: first.id, revision: first.revision } }, 'agent');
  assert.equal((await submit(await pendingSecret(app), app.cookie)).status, 202);
  assert.deepEqual(secretReply.parse(await replacement).value, { ...first, revision: 2 });
  assert.deepEqual(app.host.approvals.list('owner'), []);
});
