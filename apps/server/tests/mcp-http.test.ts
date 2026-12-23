import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { studioLimits } from '@sanaa/contracts';
import { compose } from '../src/composition/index.js';
import { createErrors } from '../src/errors.js';
import { localAccessPolicy } from '../src/http/access.js';
import { serveMcp } from '../src/http/mcp.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { route } from '../src/http/router.js';

// What /mcp promises about a request's body and its caller, whatever turns the Node request into a Fetch one.

setFlagsFromString('--expose-gc');
const collectGarbage: () => void = runInNewContext('gc');

const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

async function listen(context: TestContext, server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(() => { server.close(); server.closeAllConnections(); });
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  return 'http://127.0.0.1:' + bound.port;
}

async function studio(context: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-mcp-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  const ownerSession = createOwnerSession();
  let address = '';
  const server = createServer((req, res) => {
    void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken: 'a'.repeat(64), studio: root }, req, res);
  });
  address = await listen(context, server);
  context.after(async () => { await host.close(); await rm(root, { recursive: true, force: true }); });
  return { address, host };
}

test('MCP refuses an oversized or malformed body in Studio\'s own words', async context => {
  const { address } = await studio(context);
  const send = async (body: string) => {
    const response = await fetch(address + '/mcp', { method: 'POST', headers, body });
    return { status: response.status, body: await response.json() };
  };
  const refusal = (message: string) => ({ status: 400, body: { ok: false, code: 'invalid_input', message } });
  const oversized = 'x'.repeat(studioLimits.jsonRequestBytes + 1);
  // Repeated, because a server that closes on an unread upload loses the answer only some of the time.
  for (let attempt = 0; attempt < 5; attempt++) assert.deepEqual(await send(oversized), refusal('The request is too large.'));
  const malformed = refusal('Send a valid JSON request body.');
  assert.deepEqual(await send('x'.repeat(studioLimits.jsonRequestBytes)), malformed, 'A body at the limit is read whole.');
  assert.deepEqual(await send(''), malformed);
});

test('MCP takes a call of any size up to the request limit', async context => {
  const { address } = await studio(context);
  const call = async (padding: string) => {
    const body = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_tools",'
      + '"arguments":{"query":"export"},"_meta":{"padding":' + padding + '}}}';
    const response = await fetch(address + '/mcp', { method: 'POST', headers, body });
    assert.equal(response.status, 200);
    const reply = await response.json();
    assert.ok(reply && typeof reply === 'object' && 'result' in reply, 'The tool answers the call.');
  };
  await call('"' + 'x'.repeat(2 * 1024 ** 2) + '"');
  // Just under the limit as sent, and several times over it if the numbers were written out again.
  await call('[' + '1e20,'.repeat(Math.floor((studioLimits.jsonRequestBytes - 512) / 5)) + '0]');
});

test('MCP refuses a caller without the token before it reads the body', { timeout: 30_000 }, async context => {
  const { address, host } = await studio(context);
  await host.settings.setLocalAccess('locked');
  // The body is announced and never sent, so only a refusal that does not wait for it can arrive.
  const client = request(address + '/mcp', { method: 'POST', headers: { ...headers, 'content-length': '64' } });
  const answered = new Promise<IncomingMessage>((resolve, reject) => { client.on('response', resolve); client.on('error', reject); });
  client.flushHeaders();
  assert.equal((await answered).statusCode, 401);
  client.destroy();
});

test('a client that leaves aborts its MCP call, also after a garbage collection', { timeout: 30_000 }, async context => {
  let started: (signal: AbortSignal) => void = () => {};
  const running = new Promise<AbortSignal>(resolve => { started = resolve; });
  const server = createServer((req, res) => {
    void serveMcp({ req, res, caller: { kind: 'external-agent' }, reporter: createErrors().reporter, async mount(incoming) {
      started(incoming.signal);
      await once(incoming.signal, 'abort');
      // The call holds its request while it runs, as a tool call does.
      return new Response(incoming.method);
    } });
  });
  const address = await listen(context, server);
  const client = request(address + '/mcp', { method: 'POST', headers });
  client.on('error', () => {});
  client.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call' }));
  const signal = await running;
  for (let pass = 0; pass < 5; pass++) { await sleep(10); collectGarbage(); }
  assert.equal(signal.aborted, false);
  const aborted = once(signal, 'abort');
  client.destroy();
  await aborted;
});
