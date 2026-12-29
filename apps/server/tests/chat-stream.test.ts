import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, IncomingMessage, request, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import test, { type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createRun, type ActiveRun } from '../../../features/chat/src/run.js';
import { openChatStream, streamChat } from '../src/http/chat.js';

test('a shared chat stream whose page has already gone is not kept', async () => {
  const host = {} as Parameters<typeof openChatStream>[0];
  const name = randomUUID();
  const request = new IncomingMessage(new Socket());
  const gone = new ServerResponse(request);
  gone.destroy();
  openChatStream(host, gone, name);
  request.url = '/api/chat?hub=' + name;
  // A kept stream would let this send go on to start a reply.
  await assert.rejects(streamChat(host, request, new ServerResponse(request)), /chat stream has closed/);
});

type Host = Parameters<typeof openChatStream>[0];

/** The two chat routes on a real server, over real runs, noting each reply Studio is asked to stop. */
async function studio(t: TestContext) {
  const runs = new Map<string, ActiveRun>();
  const stopped: string[] = [];
  const call = async ({ id, input }: { id: string; input: { id: string } }) => {
    if (id === 'chat.stop') stopped.push(input.id);
    return { ok: true, value: { id: input.id } };
  };
  const host = { dispatcher: { call }, chat: { run: (id: string) => runs.get(id) } } as unknown as Host;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://studio.invalid');
    if (url.pathname === '/api/chat/stream') openChatStream(host, res, url.searchParams.get('hub'));
    else void streamChat(host, req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const port = (server.address() as { port: number }).port;
  function run() {
    const id = randomUUID();
    const made = createRun({ id, token: 't', redactor: { push: delta => delta, flush: () => '' }, now: () => 0, timing: () => undefined, assistant: { id, createdAt: 0, role: 'assistant', content: '' } });
    runs.set(id, made);
    return made;
  }
  return { run, stopped, open: (path: string, body?: unknown) => connect({ port, path }, body) };
}

/** One connection, read only when the test asks, so a page that falls behind can be played. */
async function connect({ port, path }: { port: number; path: string }, body?: unknown) {
  const req = request({ host: '127.0.0.1', port, path, method: body ? 'POST' : 'GET' });
  req.end(body ? JSON.stringify(body) : undefined);
  const [response] = await once(req, 'response') as [IncomingMessage];
  response.pause();
  let text = '';
  response.setEncoding('utf8').on('error', () => undefined).on('data', (chunk: string) => { text += chunk; });
  const read = () => { response.resume(); return () => text; };
  return { response, read, close: () => { req.destroy(); },
    async all() { read(); if (!response.readableEnded) await once(response, 'end'); return text; } };
}

async function until(done: () => boolean) {
  while (!done()) await delay(5);
}

const textEvent = (delta: string) => 'event: text\ndata: ' + JSON.stringify({ delta }) + '\n\n';
const endEvent = 'event: end\ndata: {"status":"succeeded"}\n\n';
const carried = (run: ActiveRun, chunk: string) => 'data: ' + JSON.stringify({ run: run.id, chunk }) + '\n\n';

test('a reply\u2019s own stream carries these exact bytes and ends after its last event', async t => {
  const app = await studio(t);
  const reply = app.run();
  reply.emit({ kind: 'text', text: 'Hello\nthere' });
  const stream = await app.open('/api/chat', { id: reply.id });
  reply.emit({ kind: 'tool_use', id: 'tool-1', name: 'get_page_context', input: {} });
  reply.finish();
  assert.equal(await stream.all(), textEvent('Hello\nthere')
    + 'event: tool\ndata: {"kind":"tool_use","id":"tool-1","name":"get_page_context","input":{}}\n\n' + endEvent);
  assert.equal(stream.response.headers['content-type'], 'text/event-stream; charset=utf-8');
  assert.equal(stream.response.headers['cache-control'], 'no-cache, no-transform');
  const failed = app.run();
  failed.finish({ code: 'unavailable', message: 'Sign in first.' });
  assert.equal(await (await app.open('/api/chat', { id: failed.id })).all(),
    'event: error\ndata: {"code":"unavailable","message":"Sign in first."}\n\n');
  assert.deepEqual(app.stopped, []);
});

test('the shared stream carries two replies and stays open after both end', async t => {
  const app = await studio(t);
  const hub = randomUUID();
  const stream = await app.open('/api/chat/stream?hub=' + hub);
  const text = stream.read();
  const [first, second] = [app.run(), app.run()];
  for (const reply of [first, second]) await (await app.open('/api/chat?hub=' + hub, { id: reply.id })).all();
  first.emit({ kind: 'text', text: 'one' });
  second.emit({ kind: 'text', text: 'two' });
  second.finish();
  first.finish();
  const expected = carried(first, textEvent('one')) + carried(second, textEvent('two')) + carried(second, endEvent) + carried(first, endEvent);
  await until(() => text().length >= expected.length);
  await delay(50);
  assert.equal(text(), expected);
  assert.equal(stream.response.complete, false);
  stream.close();
  await delay(50);
  assert.deepEqual(app.stopped, [], 'A finished reply is not stopped again.');
});

/** Far more events than a channel holds by default, and more bytes than the sockets buffer. */
function speak(reply: ActiveRun, count: number) {
  for (let index = 0; index < count; index++) reply.emit({ kind: 'text', text: index + ':' + 'x'.repeat(2000) });
}
const spoken = (count: number) => Array.from({ length: count }, (_, index) => textEvent(index + ':' + 'x'.repeat(2000))).join('');

for (const shared of [false, true]) {
  test('a page that reads slowly keeps a long reply on ' + (shared ? 'the shared stream' : 'its own stream'), async t => {
    const app = await studio(t);
    const reply = app.run();
    speak(reply, 3000);
    const hub = randomUUID();
    const sharedStream = shared ? await app.open('/api/chat/stream?hub=' + hub) : undefined;
    const sent = await app.open(shared ? '/api/chat?hub=' + hub : '/api/chat', { id: reply.id });
    speak(reply, 3000);
    reply.finish();
    const events = [spoken(3000), spoken(3000), endEvent].join('').split(/(?<=\n\n)/);
    const expected = shared ? events.map(event => carried(reply, event)).join('') : events.join('');
    await delay(100);
    const stream = sharedStream ?? sent;
    const text = stream.read();
    await until(() => text().length >= expected.length || stream.response.readableEnded || stream.response.destroyed);
    assert.equal(text().length, expected.length);
    assert.ok(text() === expected, 'Every event arrives once, in order.');
    assert.deepEqual(app.stopped, []);
  });
}

test('closing a stream stops only the unfinished replies it carries', async t => {
  const app = await studio(t);
  const [one, two] = [randomUUID(), randomUUID()];
  const first = await app.open('/api/chat/stream?hub=' + one);
  await app.open('/api/chat/stream?hub=' + two);
  const [running, finished, other, own] = [app.run(), app.run(), app.run(), app.run()];
  for (const reply of [running, finished]) await (await app.open('/api/chat?hub=' + one, { id: reply.id })).all();
  await (await app.open('/api/chat?hub=' + two, { id: other.id })).all();
  const alone = await app.open('/api/chat', { id: own.id });
  finished.finish();
  first.close();
  await until(() => app.stopped.length > 0);
  await delay(50);
  assert.deepEqual(app.stopped, [running.id]);
  alone.close();
  await until(() => app.stopped.length > 1);
  assert.deepEqual(app.stopped, [running.id, own.id]);
});
