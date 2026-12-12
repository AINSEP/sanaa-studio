import assert from 'node:assert/strict';
import { deferred } from '../../../development/test-support/deferred.js';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { delimiter, join, resolve } from 'node:path';
import test from 'node:test';
import { setImmediate as nextTurn, setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { build } from 'esbuild';
import { createAgentClient } from '@sanaa/chat-agent';
import type { ChatProvider } from '@sanaa/chat';
import { runChatProviderContractTests } from '@sanaa/chat/testing';
import { chatMessage, defineTool, empty, failure, providerId, providerStatuses, Refusal, type ProviderStatus, type WorkerTurn } from '@sanaa/contracts';
import sharp from 'sharp';
import { z } from 'zod';
import { compose } from '../src/composition/index.js';
import { createApprovals } from '../src/approvals.js';
import { createErrors } from '../src/errors.js';
import { createDispatcher } from '../src/tool-operations.js';
import { localAccessPolicy } from '../src/http/access.js';
import { route } from '../src/http/router.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { commandGuidance } from '../src/adapters/jini/command-surface.js';
import { sessionScope } from '../src/composition/slices/chat.js';

const ownerSession = createOwnerSession();
const ownerHeaders = { cookie: ownerSession.desktopCookie() };
const mcpToken = 'b'.repeat(64);
const inventory: ProviderStatus[] = [
  { id: 'claude', installed: true, auth: 'signed-in' },
  { id: 'codex', installed: false, auth: 'unknown' },
  { id: 'opencode', installed: false, auth: 'unknown' },
  { id: 'gemini', installed: true, auth: 'unsupported' },
];

test('each provider has its own session scope, so adding one leaves the others unchanged', () => {
  const rest = ['default', 'bypass', 'thread'];
  assert.deepEqual(JSON.parse(sessionScope('opencode', rest)), ['cli-v1', 'opencode', 'subq/subq-savant-1.4', ...rest]);
  assert.deepEqual(JSON.parse(sessionScope('claude', rest)), ['cli-v1', 'claude', 'sonnet', ...rest]);
  assert.notEqual(sessionScope('claude', rest), sessionScope('codex', rest));
});

async function fixture({ provider, root }: { provider: ChatProvider; root: string }) {
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false, agent: provider });
  await host.settings.setLocalAccess('locked');
  let address = '';
  const server = createServer((req, res) => { void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken, studio: root }, req, res); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  const post = (path: string, body: unknown, signal?: AbortSignal) => fetch(address + path, { method: 'POST',
    headers: { 'content-type': 'application/json', ...ownerHeaders }, body: JSON.stringify(body), signal });
  return { host, address, post,
    async close() { server.close(); server.closeAllConnections(); await host.close(); },
  };
}

async function mcpRead(turn: Pick<WorkerTurn, 'token'>, required: { address: string; signal: AbortSignal; work(client: Client): Promise<void> }) {
  const mcp = new Client({ name: 'fixture-provider', version: '1' });
  const transport = new StreamableHTTPClientTransport(new URL(required.address + '/mcp'), {
    requestInit: { headers: { authorization: 'Bearer ' + turn.token } },
  });
  try {
    await mcp.connect(transport, { signal: required.signal });
    await required.work(mcp);
  } finally { await mcp.close(); }
}

function tools(mcp: Client, signal: AbortSignal) {
  return async (toolId: string, input: unknown) => mcp.callTool({ name: 'execute_delegated_tool', arguments: { toolId, input } }, undefined, { signal, timeout: 10_000 });
}
async function fakeHarness() {
  const root = await mkdtemp(resolve('.cache/chat-test-'));
  let address = '';
  const provider: ChatProvider = {
    inventory: async () => inventory,
    async run({ turn, signal, emit }) {
      signal.throwIfAborted();
      emit({ kind: 'text', text: 'Fixture started. ' });
      await mcpRead(turn, { address, signal, async work(mcp) {
        if (turn.provider === 'local') {
          const reply = await mcp.callTool({ name: 'search_tools', arguments: { query: turn.message } }, undefined, { signal });
          emit({ kind: 'text', text: JSON.stringify(reply).slice(0, 24_000) });
          return;
        }
        const call = tools(mcp, signal);
        const context = await call('get_page_context', {});
        assert.match(JSON.stringify(context), /"folderId/);
        const renamed = await call('asset.rename', { id: turn.message, name: 'Fixture rename' });
        assert.notEqual(renamed.isError, true);
        const trash = await call('asset.trash', { id: turn.message });
        emit({ kind: 'text', text: trash.isError ? 'Kept the asset.' : 'Moved the asset to Trash.' });
      } });
      return turn.provider === 'local' ? {} : { session: 'fixture-session' };
    },
  };
  return { root, provider, bind(value: string) { address = value; } };
}

runChatProviderContractTests({ name: 'Fake chat adapter', async setup() {
  const harness = await fakeHarness();
  const app = await fixture(harness);
  harness.bind(app.address);
  return { provider: harness.provider, expected: /video\.trim/,
    turn: { id: randomUUID(), provider: 'local', message: 'trim footage', history: '', token: mcpToken },
    async close() { await app.close(); await rm(harness.root, { recursive: true, force: true }); },
  };
} });

test('fake model streams through scoped MCP, waits for owner denial or approval, and restores SQLite history', { timeout: 25_000 }, async () => {
  const harness = await fakeHarness();
  try {
    await chatRoundTrip(harness);
    const reboot = await fixture(harness);
    try {
      const history = await reboot.host.dispatcher.call({ id: 'chat.history', input: {} }, 'owner');
      assert.ok(history.ok);
      const rows = z.array(chatMessage).parse(history.value);
      assert.deepEqual(rows.map(row => row.runStatus), [undefined, 'succeeded', undefined, 'succeeded']);
      assert.ok(rows.at(-1)?.events?.some(event => event.kind === 'tool_use' && event.name === 'studio_approval'));
      assert.match(rows.at(-1)!.content, /Moved the asset to Trash/);
    } finally { await reboot.close(); }
  } finally { await rm(harness.root, { recursive: true, force: true }); }
});

async function chatRoundTrip(harness: Awaited<ReturnType<typeof fakeHarness>>) {
  const app = await fixture(harness);
  harness.bind(app.address);
  try {
    const folderId = randomUUID();
    await app.host.dispatcher.call({ id: 'studio.context.set', input: { route: '/library', selectedIds: [], visibleIds: [], folderId } }, 'owner');
    const assetId = await seed(app);
    await reviewRun({ app, assetId, approve: false });
    const found = await app.host.dispatcher.call({ id: 'asset.get', input: { id: assetId } }, 'owner');
    assert.ok(found.ok, 'Denial leaves the original reachable.');
    await reviewRun({ app, assetId, approve: true });
    const trashed = await app.host.dispatcher.call({ id: 'library.trash.list', input: {} }, 'owner');
    assert.ok(trashed.ok);
    assert.match(JSON.stringify(trashed.value), new RegExp(assetId));
    assert.equal((await app.host.dispatcher.call({ id: 'chat.history', input: {} }, 'agent')).ok, false, 'MCP cannot read the owner transcript.');
  } finally { await app.close(); }
}

test('stopping a run cancels its delegated approval before owner re-dispatch', { timeout: 20_000 }, async () => {
  const harness = await fakeHarness();
  const app = await fixture(harness);
  harness.bind(app.address);
  try {
    await app.host.dispatcher.call({ id: 'studio.context.set', input: { route: '/library', selectedIds: [], visibleIds: [], folderId: randomUUID() } }, 'owner');
    const assetId = await seed(app);
    const runId = randomUUID();
    const response = await app.post('/api/chat', { message: assetId, provider: 'claude', runId }, AbortSignal.timeout(12_000));
    const wire = await readReview(response, async id => {
      assert.ok((await (await app.post('/api/tools/call', { id: 'chat.stop', input: { id: runId } })).json()).ok);
      const approved = await app.post('/api/tools/call', { id: 'chat.approval.respond', input: { id, approve: true } });
      assert.equal((await approved.json()).ok, false, 'The held approval was canceled.');
    });
    assert.match(wire, /"status":"canceled"/);
    const trash = await app.host.dispatcher.call({ id: 'library.trash.list', input: {} }, 'owner');
    assert.ok(trash.ok);
    assert.doesNotMatch(JSON.stringify(trash.value), new RegExp(assetId));
  } finally { await app.close(); await rm(harness.root, { recursive: true, force: true }); }
});

test('chat.stop aborts a delegated write before the write leaves the lane', { timeout: 15_000 }, async () => {
  const root = await mkdtemp(resolve('.cache/chat-stop-'));
  const entered = deferred<AbortSignal>();
  const finish = deferred<void>();
  const run = deferred<ChatProvider['run']>();
  const provider: ChatProvider = { inventory: async () => inventory, run: async input => (await run.promise)(input) };
  const app = await fixture({ root, provider });
  const id = 'fixture.long_write';
  app.host.tools.attach([{ derived: { [id]: 'write' }, tools: [defineTool({ id, risk: 'write', description: 'Hold a write open.',
    input: empty, example: {}, async run(_, { signal }) {
      assert.ok(signal);
      entered.resolve(signal);
      await finish.promise;
      return {};
    } })] }]);
  run.resolve(async ({ signal }) => { await app.host.dispatcher.call({ id, input: {} }, 'agent', { signal }); return {}; });
  try {
    const runId = randomUUID();
    await chatCall(app, 'chat.send', { runId, message: 'Hold a write', provider: 'claude' });
    const signal = await entered.promise;
    const stop = await app.post('/api/tools/call', { id: 'chat.stop', input: { id: runId } }, AbortSignal.timeout(3000));
    assert.deepEqual(await stop.json(), { ok: true, value: { stopped: true } });
    assert.equal(signal.aborted, true);
  } finally {
    finish.resolve();
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('dispatcher idle drains the audit of an unlaned write', async () => {
  const started = deferred<void>();
  const finish = deferred<void>();
  const tool = defineTool({ id: 'fixture.interrupt', description: 'Interrupt a write.', input: empty, example: {},
    risk: 'write', serialize: false, run: () => ({ stopped: true }) });
  const dispatcher = createDispatcher({ registry: new Map([[tool.id, tool]]), errors: createErrors(),
    approvals: createApprovals(() => Date.now()), audit: async () => { started.resolve(); await finish.promise; } });
  const call = dispatcher.call({ id: tool.id, input: {} }, 'owner');
  await started.promise;
  const idle = dispatcher.idle();
  try {
    const drained = await Promise.race([idle.then(() => true), nextTurn(false)]);
    assert.equal(drained, false);
  } finally {
    finish.resolve();
    await idle;
    assert.deepEqual(await call, { ok: true, value: { stopped: true } });
  }
});

async function seed(app: Awaited<ReturnType<typeof fixture>>) {
  const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#123456' } }).png().toBuffer();
  const { uploadId } = await app.host.files.stage(png);
  assert.ok((await app.host.dispatcher.call({ id: 'asset.import', input: { id: uploadId, uploadId, name: 'Fixture', folderId: null } }, 'owner')).ok);
  return uploadId;
}
async function reviewRun({ app, assetId, approve }: { app: Awaited<ReturnType<typeof fixture>>; assetId: string; approve: boolean }) {
  const reply = await app.post('/api/chat', { message: assetId, provider: 'claude' }, AbortSignal.timeout(15_000));
  const wire = await readReview(reply, id => respond({ app, id, approve }));
  assert.match(wire, /event: text[\s\S]*"name":"get_page_context"[\s\S]*"name":"asset.rename"[\s\S]*"name":"asset.trash"[\s\S]*"name":"studio_approval"/);
  assert.match(wire, /event: end/);
}

async function readReview(reply: Response, answer: (id: string) => Promise<void>) {
  assert.equal(reply.status, 200);
  const reader = reply.body!.getReader();
  const encoding = new TextDecoder();
  let wire = '';
  let answered = false;
  try {
    for (;;) {
      const frame = await reader.read();
      if (frame.done) break;
      wire += encoding.decode(frame.value, { stream: true });
      const match = /"name":"studio_approval","id":"([^"]+)","input":/.exec(wire);
      if (match && !answered) { answered = true; await answer(match[1]!); }
    }
  } finally { await reader.cancel(); }
  assert.ok(answered);
  return wire;
}
async function respond({ app, id, approve }: { app: Awaited<ReturnType<typeof fixture>>; id: string; approve: boolean }) {
  const request = { id: 'chat.approval.respond', input: { id, approve } };
  const credentialOnly = await fetch(app.address + '/api/tools/call', { method: 'POST',
    headers: { authorization: 'Bearer ' + mcpToken, 'content-type': 'application/json' }, body: JSON.stringify(request) });
  assert.equal(credentialOnly.status, 403, 'The MCP descriptor bearer cannot answer a live approval card.');
  const denied = await fetch(app.address + '/api/tools/agent', {
    method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'chat.approval.respond', input: { id, approve: true } }),
  });
  assert.equal((await denied.json()).ok, false, 'Agent identity cannot decide any approval.');
  assert.equal((await (await app.post('/api/tools/call', request)).json()).ok, true);
  assert.equal((await (await app.post('/api/tools/call', request)).json()).ok, false, 'A decision cannot be reused.');
}

runChatProviderContractTests({ name: 'Separate worker adapter', async setup() {
  const app = await subprocessFixture();
  return { provider: app.provider, expected: /video\.trim/,
    turn: { id: randomUUID(), provider: 'local', message: 'trim footage', history: '', token: mcpToken }, close: app.close };
} });

test('bundled agent scopes MCP, resumes the native CLI and terminates its child on Stop', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture();
  try {
    const first = await nativeTurn(app);
    assert.match(first, /"name":"get_page_context"/);
    assert.match(first, /Started fixture at \/library/);
    assert.match(await nativeTurn(app), /Resumed fixture at \/library/);
    await verifyNativeStop(app);
  } finally { await app.close(); }
});

async function nativeTurn(app: Awaited<ReturnType<typeof subprocessFixture>>, provider: 'codex' | 'opencode' = 'codex') {
  const response = await app.post('/api/chat', { provider, message: 'Reply with the fixture route.' }, AbortSignal.timeout(12_000));
  assert.equal(response.status, 200);
  return response.text();
}

async function subprocessFixture(cli: 'codex' | 'opencode' = 'codex') {
  const root = await mkdtemp(resolve('.cache/chat-worker-'));
  const bin = join(root, 'bin');
  await mkdir(bin);
  const fake = join(bin, cli);
  await copyFile('apps/server/tests/fixtures/' + cli + '-cli.sh', fake);
  await copyFile('apps/server/tests/fixtures/' + cli + '-cli.mjs', fake + '.mjs');
  await chmod(fake, 0o700);
  if (cli === 'opencode') await writeFile(join(bin, 'opencode-auth'), 'signed-in');
  const entry = join(root, 'agent.mjs');
  await build({ entryPoints: ['apps/agent/src/main.ts'], outfile: entry, bundle: true, format: 'esm', platform: 'node',
    conditions: ['@sanaa/source'], banner: { js: "import { createRequire as sanaaCreateRequire } from 'node:module'; const require = sanaaCreateRequire(import.meta.url);" } });
  let address = '';
  const provider = createAgentClient({ entry, execPath: process.execPath, cwd: root, electron: false, state: join(root, 'agent-state'),
    path: [bin, process.env.PATH ?? ''].join(delimiter), endpoint: () => address + '/mcp', commandGuidance });
  const app = await fixture({ provider, root });
  address = app.address;
  return { ...app, provider, bin, async close() {
    await app.close();
    provider.stop();
    await rm(root, { recursive: true, force: true });
  } };
}

test('opencode launches the pinned SubQ model with MCP config, a stdin prompt and CLI resume', { timeout: 40_000 }, async () => {
  const app = await subprocessFixture('opencode');
  try {
    const first = await nativeTurn(app, 'opencode');
    assert.match(first, /Started fixture at \/library with subq\/subq-savant-1\.4/);
    assert.match(first, /"kind":"ext","name":"model","data":\{"model":"subq\/subq-savant-1\.4"\}/);
    assert.match(await nativeTurn(app, 'opencode'), /Resumed fixture at \/library/);
    await rm(join(app.bin, 'opencode-auth'));
    const listed = z.object({ providers: providerStatuses }).parse(await chatCall(app, 'chat.providers', { refresh: true }));
    assert.equal(listed.providers.find(row => row.id === 'opencode')?.auth, 'signed-out');
    assert.match(await nativeTurn(app, 'opencode'), /OpenCode is not signed in\. Run `opencode auth login`/);
  } finally { await app.close(); }
});

test('disconnecting the dock cancels the provider and revokes its MCP credential', { timeout: 15_000 }, async () => {
  const root = await mkdtemp(resolve('.cache/chat-cancel-'));
  const work = deferred<string>();
  const provider: ChatProvider = { inventory: async () => inventory, async run({ turn, signal, emit }) {
    emit({ kind: 'text', text: 'Waiting for cancellation.' });
    await new Promise<void>(resolve => { signal.addEventListener('abort', () => resolve(), { once: true }); });
    work.resolve(turn.token);
    signal.throwIfAborted();
    return {};
  } };
  const app = await fixture({ root, provider });
  try {
    const reply = await app.post('/api/chat', { message: 'Wait', provider: 'local' }, AbortSignal.timeout(10_000));
    const reader = reply.body!.getReader();
    assert.match(new TextDecoder().decode((await reader.read()).value), /Waiting for cancellation/);
    await reader.cancel();
    const token = await work.promise;
    const unauthorized = await fetch(app.address + '/mcp', {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(unauthorized.status, 401);
  } finally { await app.close(); await rm(root, { recursive: true, force: true }); }
});

test('SQLite restores independent conversations, manual titles and scoped CLI resume IDs across a restart', { timeout: 15_000 }, async () => {
  const root = await mkdtemp(resolve('.cache/chat-conversations-'));
  const seen: Array<Pick<WorkerTurn, 'message' | 'history' | 'session' | 'reasoning'>> = [];
  const provider: ChatProvider = { inventory: async () => inventory, async run({ turn, emit }) {
    seen.push(turn);
    emit({ kind: 'text', text: 'Reply to ' + turn.message });
    return { session: turn.session ?? 'session-' + turn.message };
  } };
  try {
    const ids = await seedConversations({ root, provider });
    await verifyRestoredConversations({ root, provider }, ids);
    assert.deepEqual(seen.map(turn => turn.session), [undefined, undefined, 'session-One idea']);
    assert.equal(seen[1]?.history, '');
    assert.match(seen[2]!.history, /One idea/);
    assert.doesNotMatch(seen[2]!.history, /Other idea/);
    assert.equal(seen[2]?.reasoning, 'high');
  } finally { await rm(root, { recursive: true, force: true }); }
});

type HttpFixture = Awaited<ReturnType<typeof fixture>>;
const conversationIds = z.object({ id: z.uuid(), title: z.string().nullable() });
async function chatCall(app: HttpFixture, id: string, input: unknown) {
  const reply = await app.host.dispatcher.call({ id, input }, 'owner');
  assert.ok(reply.ok, JSON.stringify(reply));
  return reply.value;
}

test('the selected chat provider survives a server restart', async () => {
  const root = await mkdtemp(resolve('.cache/chat-selection-'));
  const deps = { root, provider: { inventory: async () => inventory, async run() { return {}; } } satisfies ChatProvider };
  try {
    const first = await fixture(deps);
    try { assert.deepEqual(await chatCall(first, 'chat.provider.select', { provider: 'opencode' }), { selected: 'opencode' }); }
    finally { await first.close(); }
    const second = await fixture(deps);
    try {
      const state = z.object({ selected: providerId }).parse(await chatCall(second, 'chat.providers', {}));
      assert.equal(state.selected, 'opencode');
    } finally { await second.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});
async function sendReply(app: HttpFixture, input: object) {
  const response = await app.post('/api/chat', input, AbortSignal.timeout(10_000));
  assert.equal(response.status, 200);
  const text = await response.text();
  assert.equal(text.match(/event: (end|error)/g)?.length, 1, text);
  return text;
}

test('the owner sees a reference for unexpected chat failures in the stream and saved reply', async () => {
  const root = await mkdtemp(resolve('.cache/chat-incident-'));
  const provider: ChatProvider = { inventory: async () => inventory, async run() { throw new Error('TypeError: worker setup failed'); } };
  try {
    const app = await fixture({ root, provider });
    try {
      const wire = await sendReply(app, { provider: 'local', message: 'Start a chat turn' });
      const message = wire.match(/The assistant could not complete this reply\. Try again\. Reference ERR-[A-F0-9-]+\./)?.[0];
      assert.ok(message);
      assert.doesNotMatch(wire, /worker setup failed/);
      const reply = (await app.host.chat.read()).at(-1);
      assert.equal(reply?.runStatus, 'failed');
      assert.equal(reply?.content, message);
    } finally { await app.close(); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

async function seedConversations(deps: Parameters<typeof fixture>[0]) {
  const app = await fixture(deps);
  try {
    const first = conversationIds.parse(await chatCall(app, 'chat.conversation.create', {})).id;
    const other = conversationIds.parse(await chatCall(app, 'chat.conversation.create', {})).id;
    assert.match(await sendReply(app, { conversationId: first, message: 'One idea', provider: 'claude' }), /Reply to One idea/);
    assert.match(await sendReply(app, { conversationId: other, message: 'Other idea', provider: 'claude' }), /Reply to Other idea/);
    const initial = z.array(conversationIds).parse(await chatCall(app, 'chat.conversation.list', {}));
    assert.deepEqual(initial.find(row => row.id === first)?.title, 'One idea');
    await chatCall(app, 'chat.conversation.rename', { id: first, title: 'Project notes' });
    assert.equal((await app.host.dispatcher.call({ id: 'chat.conversation.list', input: {} }, 'agent')).ok, false);
    return { first, other };
  } finally { await app.close(); }
}
async function verifyRestoredConversations(deps: Parameters<typeof fixture>[0], { first, other }: { first: string; other: string }) {
  const app = await fixture(deps);
  try {
    assert.match(await sendReply(app, { conversationId: first, message: 'Continue', provider: 'claude', reasoning: 'high' }), /Reply to Continue/);
    const list = z.array(conversationIds).parse(await chatCall(app, 'chat.conversation.list', {}));
    assert.equal(list.find(row => row.id === first)?.title, 'Project notes');
    const messages = z.array(chatMessage).parse(await chatCall(app, 'chat.history', { conversationId: first }));
    assert.deepEqual(messages.map(row => row.content), ['One idea', 'Reply to One idea', 'Continue', 'Reply to Continue']);
    const otherMessages = z.array(chatMessage).parse(await chatCall(app, 'chat.history', { conversationId: other }));
    assert.deepEqual(otherMessages.map(row => row.content), ['Other idea', 'Reply to Other idea']);
    await chatCall(app, 'chat.conversation.delete', { id: other });
    assert.equal(z.array(conversationIds).parse(await chatCall(app, 'chat.conversation.list', {})).length, 1);
    assert.equal((await app.host.dispatcher.call({ id: 'chat.history', input: { conversationId: other } }, 'owner')).ok, false);
  } finally { await app.close(); }
}

test('a runtime refusal persists readable text, and explicit Stop emits a single canceled terminal', { timeout: 15_000 }, async () => {
  const root = await mkdtemp(resolve('.cache/chat-terminal-'));
  const provider: ChatProvider = { inventory: async () => inventory, async run({ turn, signal, emit }) {
    if (turn.provider === 'gemini') throw new Refusal('unavailable', 'Sign-in is no longer supported.');
    signal.throwIfAborted();
    emit({ kind: 'text', text: 'Started.' });
    await new Promise<void>(resolve => { signal.addEventListener('abort', () => resolve(), { once: true }); });
    signal.throwIfAborted();
    return {};
  } };
  const app = await fixture({ root, provider });
  try {
    const { id: conversationId } = conversationIds.parse(await chatCall(app, 'chat.conversation.create', {}));
    const failed = await sendReply(app, { conversationId, message: 'Hello', provider: 'gemini' });
    assert.match(failed, /event: error[\s\S]*Sign-in is no longer supported/);
    await stopReply(app, conversationId);
    const messages = z.array(chatMessage).parse(await chatCall(app, 'chat.history', { conversationId }));
    assert.equal(messages[1]?.content, 'Sign-in is no longer supported.');
    assert.equal(messages[1]?.runStatus, 'failed');
    assert.equal(messages[3]?.runStatus, 'canceled');
  } finally { await app.close(); await rm(root, { recursive: true, force: true }); }
});
async function stopReply(app: HttpFixture, conversationId: string) {
  const runId = randomUUID();
  const response = await app.post('/api/chat', { conversationId, runId, message: 'Wait' }, AbortSignal.timeout(10_000));
  const reader = response.body!.getReader();
  const encoding = new TextDecoder();
  try {
    assert.match(encoding.decode((await reader.read()).value), /Started/);
    await assert.rejects(chatCall(app, 'chat.conversation.create', {}), /Finish the active reply/);
    assert.deepEqual(await chatCall(app, 'chat.stop', { id: runId }), { stopped: true });
    let terminal = '';
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      terminal += encoding.decode(chunk.value, { stream: true });
    }
    assert.match(terminal, /event: end\ndata: {"status":"canceled"}/);
    assert.equal(terminal.match(/event: (end|error)/g)?.length, 1);
  } finally { await reader.cancel(); }
}

async function verifyNativeStop(app: HttpFixture) {
  const runId = randomUUID();
  const reply = await app.post('/api/chat', { provider: 'codex', message: 'wait for fixture stop', runId }, AbortSignal.timeout(15_000));
  assert.equal(reply.status, 200);
  const { wire, pid } = await stopNativeReply({ reply, app, runId });
  assert.ok(pid, wire);
  assert.match(wire, /event: end\ndata: {"status":"canceled"}/);
  for (let attempt = 0; attempt < 30 && processExists(pid); attempt++) await delay(100);
  assert.equal(processExists(pid), false, 'The spawned CLI no longer exists.');
}
async function stopNativeReply({ reply, app, runId }: { reply: Response; app: HttpFixture; runId: string }) {
  const reader = reply.body!.getReader();
  const decoder = new TextDecoder();
  let wire = '';
  let pid: number | undefined;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      wire += decoder.decode(chunk.value, { stream: true });
      const processId = /Waiting in fixture process (\d+)/.exec(wire)?.[1];
      if (!pid && processId) {
        pid = Number(processId);
        await chatCall(app, 'chat.stop', { id: runId });
      }
    }
    return { wire, pid };
  } finally { await reader.cancel(); }
}
function processExists(pid: number) {
  try { process.kill(pid, 0); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

test('chat preserves refusals and returns incident IDs for unexpected failures', async context => {
  const harness = await fakeHarness();
  const app = await fixture(harness);
  const incident = { ok: false, code: 'incident', message: 'Chat could not start.', errorId: 'ERR-1234' } as const;
  const report = context.mock.method(app.host.errors.reporter, 'record');
  const unavailable = { ok: false, code: 'unavailable', message: 'Provider offline.' } as const;
  const approval = { ok: false, code: 'approval_required', message: 'Review required.' } as const;
  try {
    const dispatch = context.mock.method(app.host.dispatcher, 'call', async () => incident);
    for (const [result, status] of [[incident, 500], [unavailable, 503], [approval, 403]] as const) {
      dispatch.mock.mockImplementation(async () => result);
      const response = await app.post('/api/chat', {});
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), result);
    }
    assert.equal(report.mock.callCount(), 0);
    dispatch.mock.mockImplementation(async () => { throw new Error('Unexpected chat failure'); });
    const response = await app.post('/api/chat', {});
    assert.equal(response.status, 500);
    const body = failure.parse(await response.json());
    assert.equal(body.code, 'incident');
    assert.match(body.errorId ?? '', /^ERR-/);
    assert.equal(report.mock.callCount(), 0, 'The HTTP response keeps the ID already assigned by the operation.');
    dispatch.mock.mockImplementation(async () => ({ ok: false, code: 'incident', message: 'Unrecorded failure.' } as const));
    const unrecorded = await app.post('/api/chat', {});
    assert.equal(unrecorded.status, 500);
    assert.match(failure.parse(await unrecorded.json()).errorId ?? '', /^ERR-/);
    assert.equal(report.mock.callCount(), 1);
  } finally {
    await app.close();
    await rm(harness.root, { recursive: true, force: true });
  }
});
