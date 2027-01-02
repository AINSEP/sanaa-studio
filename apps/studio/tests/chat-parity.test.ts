import assert from 'node:assert/strict';
import { deferred } from '../../../development/test-support/deferred.js';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';
import { studioTabId } from '../src/shared/studio-tab.js';

test('Studio and front-end agent calls cross the same dispatcher with different caller routes', async () => {
  const captured: Request[] = [];
  const api = createApi(async (url, init) => {
    captured.push(new Request('http://127.0.0.1:8031' + url, init));
    return Response.json({ ok: true, value: [] });
  });
  await api.invoke('asset.rename', { id: 'fixture', name: 'Cover' });
  await api.agent('asset.rename', { id: 'fixture', name: 'Cover' });
  assert.equal(captured.length, 2, 'Studio does not fetch an owner token.');
  assert.equal(captured[0]!.credentials, 'same-origin');
  assert.equal(captured[0]!.headers.get('content-type'), 'application/json');
  assert.equal(new URL(captured[0]!.url).pathname, '/api/tools/call', 'Studio uses the owner invoke route.');
  assert.equal(new URL(captured[1]!.url).pathname, '/api/tools/agent', 'WebMCP cannot impersonate the owner.');
  assert.deepEqual(await captured[0]!.json(), await captured[1]!.json(), 'Both paths carry the same tool ID and arguments.');
});

test('the dock binds the selected CLI to chat.send and preserves text and MCP tool rows', async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const captured = deferred<Request>();
  const api = createApi(async (url, init) => {
    captured.resolve(new Request('http://127.0.0.1:8031' + url, init));
    return new Response('event: text\ndata: {"delta":"hello "}\n\nevent: tool\ndata: {"kind":"tool_use","name":"get_page_context","id":"tool-1","input":{}}\n\nevent: end\ndata: {}\n\n');
  });
  const transport = makeChatTransport({ api, refresh: () => undefined, t: key => key });
  const done = deferred<unknown[]>();
  const { runId } = await transport.startRun({ agentId: 'codex', history: [{ id: 'fixture', role: 'user', content: 'Current page?' }],
    signal: AbortSignal.timeout(5000) }, { onDone: done.resolve, onError: done.reject, onEvent: () => undefined });
  const request = await captured.promise;
  assert.equal(new URL(request.url).pathname, '/api/chat');
  assert.deepEqual(await request.json(), { message: 'Current page?', provider: 'codex', runId, tab: studioTabId });
  assert.deepEqual(await done.promise, [{ kind: 'text', text: 'hello ' }, { kind: 'tool_use', name: 'get_page_context', id: 'tool-1', input: {} }]);
});

test('the transport forwards conversation identity and sends Stop using the same run ID', async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const captured = deferred<Request>();
  const stop = deferred<Request>();
  const api = createApi(async (url, init) => {
    const request = new Request('http://127.0.0.1:8031' + url, init);
    if (url === '/api/chat') {
      captured.resolve(request);
      return new Response('event: end\ndata: {"status":"canceled"}\n\n');
    }
    stop.resolve(request);
    return Response.json({ ok: true, value: { stopped: true } });
  });
  const transport = makeChatTransport({ api, refresh: () => undefined, t: key => key });
  const terminal = deferred<string>();
  let done = 0;
  const conversationId = crypto.randomUUID();
  const { runId } = await transport.startRun({ agentId: 'gemini', conversationId, context: { reasoning: 'medium' },
    history: [{ id: 'user', role: 'user', content: 'Hello' }], signal: AbortSignal.timeout(5000) }, {
    onTerminal: event => terminal.resolve(event.status), onError: terminal.reject, onEvent: () => undefined,
    onDone: () => { done++; },
  });
  await transport.stopRun(runId);
  assert.deepEqual(await (await captured.promise).json(), { message: 'Hello', provider: 'gemini', conversationId, runId, reasoning: 'medium', tab: studioTabId });
  assert.deepEqual(await (await stop.promise).json(), { id: 'chat.stop', input: { id: runId } });
  assert.equal(await terminal.promise, 'canceled');
  assert.equal(done, 1);
});

for (const fixture of [
  { wire: 'event: error\ndata: {"message":"Sign in first."}\n\n', expected: 'Sign in first.' },
  { wire: 'event: text\ndata: {"delta":"partial"}\n\n', expected: 'The assistant stream ended unexpectedly.' },
  { wire: 'event: end\ndata: {"status":"failed"}\n\n', expected: 'The assistant stream ended unexpectedly.' },
]) test('the transport settles once on ' + fixture.wire.trim(), async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const api = createApi(async () => new Response(fixture.wire));
  const errors: string[] = [];
  let dones = 0;
  const settled = deferred<void>();
  const transport = makeChatTransport({ api, refresh: settled.resolve, t: key => key });
  await transport.startRun({ history: [{ id: 'user', role: 'user', content: 'Hello' }], signal: AbortSignal.timeout(5000) }, {
    onEvent: () => undefined, onError: error => errors.push(error.message), onDone: () => { dones++; },
  });
  await settled.promise;
  assert.deepEqual(errors, [fixture.expected]);
  assert.equal(dones, 0);
});

for (const fixture of [
  { abort: 'signal', terminals: [] },
  { abort: 'cancelSignal', terminals: ['canceled'] },
]) test('aborting ' + fixture.abort + ' mid-reply ends it with the matching terminal status', async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const open = new ReadableStream<Uint8Array>({ start(controller) {
    controller.enqueue(new TextEncoder().encode('event: text\ndata: {"delta":"partial"}\n\n'));
  } });
  const api = createApi(async () => new Response(open));
  const abort = new AbortController();
  const terminals: string[] = [];
  const done = deferred<void>();
  const transport = makeChatTransport({ api, refresh: () => undefined, t: key => key });
  await transport.startRun({ history: [{ id: 'user', role: 'user', content: 'Hello' }],
    signal: fixture.abort === 'signal' ? abort.signal : AbortSignal.timeout(5000),
    ...(fixture.abort === 'cancelSignal' ? { cancelSignal: abort.signal } : {}) }, {
    onEvent: () => abort.abort(), onTerminal: event => terminals.push(event.status), onDone: () => done.resolve(), onError: done.reject,
  });
  await done.promise;
  assert.deepEqual(terminals, fixture.terminals);
});

test('the dock receives the stream refusal code with actionable text exactly once', async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const message = 'The assistant did not return a reply. Try again.';
  const api = createApi(async () => new Response('event: error\ndata: ' + JSON.stringify({ code: 'unavailable', message }) + '\n\n'));
  const settled = deferred<void>();
  const errors: Error[] = [];
  const transport = makeChatTransport({ api, refresh: settled.resolve, t: key => key });
  await transport.startRun({ history: [{ id: 'user', role: 'user', content: 'Hello' }], signal: AbortSignal.timeout(5000) }, {
    onEvent: () => undefined, onError: error => errors.push(error), onDone: () => assert.fail('Unexpected completion'),
  });
  await settled.promise;
  assert.deepEqual(errors.map(error => ({ code: Reflect.get(error, 'code'), message: error.message })),
    [{ code: 'unavailable', message: message + ' (unavailable)' }]);
});

test('a run names the picked model, the chat folder and the files on the newest message', async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const captured = deferred<Request>();
  const api = createApi(async (url, init) => {
    captured.resolve(new Request('http://127.0.0.1:8031' + url, init));
    return new Response('event: end\ndata: {"status":"succeeded"}\n\n');
  });
  const transport = makeChatTransport({ api, refresh: () => undefined, t: key => key });
  const file = { path: 'attachment:' + crypto.randomUUID(), name: 'poster.png', kind: 'image' as const, size: 3 };
  await transport.startRun({ agentId: 'claude', context: { model: 'opus', workingDirectory: '/work' }, signal: AbortSignal.timeout(5000),
    history: [{ id: 'old', role: 'user', content: 'Earlier', attachments: [{ ...file, name: 'old.png' }] },
      { id: 'user', role: 'user', content: 'Look', attachments: [file] }] },
  { onEvent: () => undefined, onError: error => assert.fail(error.message), onDone: () => undefined });
  const body = await (await captured.promise).json() as Record<string, unknown>;
  assert.deepEqual([body.model, body.workingDirectory, body.attachments], ['opus', '/work', [file]]);
});

test('runtime discovery rejects a send without posting to the server', async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const api = createApi(async () => assert.fail('No chat request while discovering runtimes'));
  const transport = makeChatTransport({ api, refresh: () => undefined, t: key => key, blocked: () => 'Checking installed CLIs…' });
  await assert.rejects(transport.startRun({ history: [{ id: 'user', role: 'user', content: 'Hello' }], signal: AbortSignal.timeout(5000) },
    { onEvent: () => undefined, onError: error => assert.fail(error.message), onDone: () => assert.fail("Unexpected completion") }), /Checking installed CLIs/);
});

test('chat displays the original HTTP failure and incident reference', async () => {
  const { makeChatTransport } = await import('../src/shared/chat-transport.js');
  const incident = { ok: false, code: 'incident', message: 'Chat failed.', errorId: 'ERR-1234' };
  const api = createApi(async () => Response.json(incident, { status: 500 }));
  const settled = deferred<void>();
  const errors: string[] = [];
  const transport = makeChatTransport({ api, refresh: settled.resolve, t: key => key });
  await transport.startRun({ history: [{ id: 'user', role: 'user', content: 'Hello' }], signal: AbortSignal.timeout(5000) }, {
    onEvent: () => undefined, onError: error => errors.push(error.message), onDone: () => assert.fail('Unexpected completion'),
  });
  await settled.promise;
  assert.deepEqual(errors, ['Chat failed. (incident) Error reference: ERR-1234']);
});

test('replies beyond the first share one stream, and stopping one leaves the others reading', async () => {
  const { chatStreams } = await import('../src/shared/chat-streams.js');
  const opened: string[] = [];
  const stopped: unknown[] = [];
  let hub!: ReadableStreamDefaultController<Uint8Array>;
  const encode = (text: string) => new TextEncoder().encode(text);
  const api = createApi(async (url, init) => {
    opened.push(String(url).split('?')[0]!);
    if (url === '/api/tools/call') {
      stopped.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true, value: { stopped: true } });
    }
    if (String(url).startsWith('/api/chat/stream')) return new Response(new ReadableStream<Uint8Array>({ start: controller => { hub = controller; } }));
    if (url === '/api/chat') return new Response(new ReadableStream<Uint8Array>({ start: controller => { controller.enqueue(encode('first')); } }));
    return Response.json({ ok: true, value: {} });
  });
  const streams = chatStreams(api);
  const send = (runId: string, signal?: AbortSignal) => streams.fetch('/api/chat', { method: 'POST', body: JSON.stringify({ runId }), signal });
  const first = await send('a');
  const stop = new AbortController();
  const [second, third] = await Promise.all([send('b', stop.signal), send('c')]);
  assert.deepEqual(opened.sort(), ['/api/chat', '/api/chat', '/api/chat', '/api/chat/stream'], 'Two connections carry three replies.');
  const reading = second.text();
  stop.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.deepEqual(stopped, [{ id: 'chat.stop', input: { id: 'b' } }]);
  const frame = 'event: end\ndata: {"status":"succeeded"}\n\n';
  hub.enqueue(encode('data: ' + JSON.stringify({ run: 'c', chunk: frame }) + '\n\n'));
  assert.equal(await third.text(), frame);
  await first.body!.cancel();
});

test('a reply read over the shared stream carries that connection\u2019s own response headers', async () => {
  const { chatStreams } = await import('../src/shared/chat-streams.js');
  const headers = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' };
  const api = createApi(async url => String(url).startsWith('/api/chat/stream')
    ? new Response(new ReadableStream<Uint8Array>(), { headers })
    : new Response(new ReadableStream<Uint8Array>()));
  const streams = chatStreams(api);
  const send = (runId: string) => streams.fetch('/api/chat', { method: 'POST', body: JSON.stringify({ runId }) });
  const first = await send('a');
  const second = await send('b');
  assert.deepEqual(Object.fromEntries(second.headers), headers);
  await second.body!.cancel();
  await first.body!.cancel();
});
