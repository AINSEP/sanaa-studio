import { chooserRunner, dialogEnvironment } from '../src/adapters/jini/folder-picker.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import type { ChatProvider } from '@sanaa/chat';
import { chatAgent, chatAttachment, chatMessage, conversation, studioSettings, type ChatAttachmentRef } from '@sanaa/contracts';
import sharp from 'sharp';
import { z } from 'zod';
import { createChatAttachments } from '../src/adapters/jini/chat-attachments.js';
import type { FolderPicker } from '../src/adapters/jini/folder-picker.js';
import { chatCall, fixture, nativeTurn, ownerHeaders, subprocessFixture, type HttpFixture } from './fixtures/chat-host.js';

type Turn = Parameters<ChatProvider['run']>[0]['turn'];
type Work = (input: Parameters<ChatProvider['run']>[0]) => Promise<unknown>;

async function scratch(context: TestContext, name: string) {
  await mkdir(resolve('.cache'), { recursive: true });
  const root = await realpath(await mkdtemp(resolve('.cache/' + name + '-')));
  context.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

/** A provider that keeps every turn it was given and answers with a session named after the message. */
function recorder(work?: Work) {
  const turns: Turn[] = [];
  const provider: ChatProvider = {
    inventory: async () => [{ id: 'claude', installed: true, auth: 'signed-in' }],
    async run(input) {
      turns.push(input.turn);
      await work?.(input);
      input.emit({ kind: 'text', text: 'Reply to ' + input.turn.message });
      return { session: input.turn.session ?? 'session-' + input.turn.message };
    },
  };
  return { provider, turns };
}

async function send(app: HttpFixture, input: object) {
  const response = await app.post('/api/chat', { provider: 'claude', ...input }, AbortSignal.timeout(12_000));
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return text;
}
const newChat = async (app: HttpFixture) => conversation.parse(await chatCall(app, 'chat.conversation.create', {})).id;
const settings = (app: HttpFixture, conversationId?: string) => chatCall(app, 'chat.conversation.settings.get', { conversationId });
const change = (app: HttpFixture, input: object) => chatCall(app, 'chat.conversation.settings.set', input);
async function agentCall(app: HttpFixture, id: string, input: unknown) {
  const reply = await app.host.dispatcher.call({ id, input }, 'agent');
  assert.ok(reply.ok, JSON.stringify(reply));
  return reply.value;
}

test('settings are per conversation, start new and split chats, survive a restart and work for the AI', async context => {
  const root = await scratch(context, 'chat-settings');
  const cli = recorder();
  let app = await fixture({ root, provider: cli.provider });
  const first = await newChat(app);
  await change(app, { conversationId: first, provider: 'claude', model: 'opus', reasoning: 'xhigh', folder: root });
  const chosen = { provider: 'claude', model: 'opus', reasoning: 'xhigh', folder: root };
  const second = await newChat(app);
  assert.deepEqual(await settings(app, second), { conversationId: second, ...chosen });
  // An agent's change stays on its conversation: a new chat still starts from the owner's own choice.
  assert.deepEqual(await agentCall(app, 'chat.conversation.settings.set', { conversationId: second, provider: 'codex' }),
    { conversationId: second, provider: 'codex', folder: root });
  assert.deepEqual(await agentCall(app, 'chat.conversation.settings.get', { conversationId: second }), { conversationId: second, provider: 'codex', folder: root });
  assert.deepEqual(await settings(app, await newChat(app)), { conversationId: (await latest(app)), ...chosen });
  await send(app, { conversationId: second, message: 'hello', provider: 'codex' });
  const split = await newChat(app);
  await chatCall(app, 'chat.conversation.seed', { conversationId: split, content: 'Earlier', sourceConversationId: second });
  assert.deepEqual(await settings(app, split), { conversationId: split, provider: 'codex', folder: root });
  await change(app, { conversationId: first, model: null, folder: null });
  await app.close();
  app = await fixture({ root, provider: cli.provider });
  assert.deepEqual(await settings(app, first), { conversationId: first, provider: 'claude', reasoning: 'xhigh' });
  assert.deepEqual(await settings(app, split), { conversationId: split, provider: 'codex', folder: root });
  const bad = await app.host.dispatcher.call({ id: 'chat.conversation.settings.set', input: { model: '--dangerous' } }, 'owner');
  assert.equal(bad.ok, false);
  await app.close();
});
test('agent behavior survives a restart and Always on is read for every new worker turn', async context => {
  const root = await scratch(context, 'agent-behavior');
  const cli = recorder();
  const first = await fixture({ root, provider: cli.provider });
  try {
    await chatCall(first, 'studio.settings.set', { alwaysOn: false, stopOnExit: true, historyCompaction: false });
  } finally { await first.close(); }
  const restarted = await fixture({ root, provider: cli.provider });
  context.after(() => restarted.close());
  const saved = studioSettings.parse(await chatCall(restarted, 'studio.settings.get', {}));
  assert.equal(saved.alwaysOn, false);
  assert.equal(saved.stopOnExit, true);
  assert.equal(saved.historyCompaction, false);
  await send(restarted, { message: 'Always on is off' });
  await chatCall(restarted, 'studio.settings.set', { alwaysOn: true });
  await send(restarted, { message: 'Always on is on' });
  assert.deepEqual(cli.turns.map(turn => turn.alwaysOn), [false, true]);
});

test('history compaction follows the saved choice at startup', async context => {
  const root = await scratch(context, 'chat-compaction');
  const { provider } = recorder();
  const first = await fixture({ root, provider });
  try {
    await chatCall(first, 'studio.settings.set', { historyCompaction: false });
    await send(first, { message: 'Record a finished reply' });
  } finally { await first.close(); }
  const db = new DatabaseSync(join(root, 'studio.sqlite'));
  try {
    const legacy = JSON.stringify([{ kind: 'tool_use', id: 'call', name: 'tool', input: { data: 'x'.repeat(70_000) } }]);
    db.prepare("UPDATE ai_chat_messages SET events_json = ? WHERE run_status = 'succeeded'").run(legacy);
    const read = () => db.prepare("SELECT events_json FROM ai_chat_messages WHERE run_status = 'succeeded'").get()?.events_json;
    const disabled = await fixture({ root, provider });
    try { await chatCall(disabled, 'studio.settings.set', { historyCompaction: true }); }
    finally { await disabled.close(); }
    assert.equal(read(), legacy);
    const enabled = await fixture({ root, provider });
    try {
      for (let attempt = 0; attempt < 50 && read() === legacy; attempt++) await delay(20);
      assert.match(String(read()), /truncated before persisting/);
    } finally { await enabled.close(); }
  } finally { db.close(); }
});

async function latest(app: HttpFixture) {
  const rows = z.array(conversation).parse(await chatCall(app, 'chat.conversation.list', {}));
  return rows.sort((a, b) => b.updatedAt - a.updatedAt)[0]!.id;
}

test('a changed model or folder starts a fresh session with the earlier messages, and switching back resumes nothing', async context => {
  const root = await scratch(context, 'chat-keys');
  const cli = recorder();
  const app = await fixture({ root, provider: cli.provider });
  const conversationId = await newChat(app);
  const turn = (message: string, extra: object = {}) => send(app, { conversationId, message, ...extra });
  await turn('one');
  await turn('two');
  await turn('three', { model: 'opus' });
  await turn('four');
  await turn('five', { workingDirectory: root });
  await turn('six', { workingDirectory: root });
  await turn('console', { provider: 'local' });
  await turn('seven', { workingDirectory: root });
  assert.deepEqual(cli.turns.map(entry => entry.session),
    [undefined, 'session-one', undefined, undefined, undefined, 'session-five', undefined, 'session-five']);
  assert.match(cli.turns[2]!.history, /one[\s\S]*two/);
  assert.match(cli.turns[3]!.history, /three/);
  await app.close();
});

test('the saved model and folder fill a message that names neither, for their own provider only', async context => {
  const root = await scratch(context, 'chat-fill');
  const cli = recorder();
  const app = await fixture({ root, provider: cli.provider });
  await change(app, { provider: 'claude', model: 'opus', reasoning: 'max', folder: root });
  await send(app, { message: 'saved' });
  await send(app, { message: 'named', model: 'haiku' });
  await send(app, { message: 'other', provider: 'codex' });
  assert.deepEqual(cli.turns.map(({ model, reasoning, workingDirectory }) => [model, reasoning, workingDirectory]),
    [['opus', 'max', root], ['haiku', 'max', root], [undefined, undefined, root]]);
  await app.close();
});

const calls = async (bin: string) => (await readFile(join(bin, 'calls.jsonl'), 'utf8')).trim().split('\n')
  .map(line => z.object({ args: z.array(z.string()), cwd: z.string(), prompt: z.string(), pid: z.number(),
    images: z.array(z.string()).optional() }).parse(JSON.parse(line)));
const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];
/** `codex exec` takes the model as a flag; the app server takes it as a config value. */
const launchModel = (args: string[]) => args.includes('app-server')
  ? JSON.parse(args.find(arg => arg.startsWith('model='))?.slice(6) ?? 'null') as string : flag(args, '--model');

function assertDefault(args: string[]) {
  assert.deepEqual(args.filter(arg => /^(?:--model|-m)(?:=|$)|^model=/.test(arg)), []);
}

for (const [cli, fullAccess] of [
  ['claude', true], ['claude', false], ['codex', true],
] as const) {
  const name = cli + (fullAccess ? ' with Full CLI access' : ' locked to Studio tools');
  test(name + ' honors a pick and delegates an unpicked turn to the runtime', { timeout: 40_000 }, async context => {
    const app = await subprocessFixture(cli, { fullAccess });
    context.after(() => app.close());
    assert.match(await nativeTurn(app, cli), /"status":"succeeded"/);
    assert.match(await send(app, { provider: cli, message: 'Reply with the fixture route.', model: 'fixture-picked-model' }), /"status":"succeeded"/);
    const [plain, picked] = await calls(app.bin);
    if (fullAccess) assertDefault(plain!.args);
    else {
      // Jini resolves a locked launch to the concrete identity returned by the Claude fixture.
      assert.equal(plain!.args.filter(arg => arg === '--model').length, 1);
      assert.equal(launchModel(plain!.args), 'claude-fixture-9');
    }
    assert.equal(launchModel(picked!.args), 'fixture-picked-model');
  });
}

test('a live Claude process never keeps an old model or folder, and a return does not resume', { timeout: 60_000 }, async context => {
  const app = await subprocessFixture('claude');
  context.after(() => app.close());
  // The one-turn fake is replaced with one that stays up between turns, as the real CLI does in a live chat.
  await copyFile('apps/server/tests/fixtures/claude-live-cli.sh', join(app.bin, 'claude'));
  await copyFile('apps/server/tests/fixtures/claude-live-cli.mjs', join(app.bin, 'claude.mjs'));
  await chmod(join(app.bin, 'claude'), 0o700);
  const folder = await scratch(context, 'chat-folder');
  const turn = async (word: string, extra: object = {}) =>
    assert.match(await send(app, { message: 'fixture ' + word, ...extra }), /"status":"succeeded"/);
  await turn('one');
  await turn('two');
  await turn('three', { model: 'fixture-model-b' });
  await turn('four');
  await turn('five', { workingDirectory: folder });
  await turn('six');
  const seen = await calls(app.bin);
  assert.equal(seen[1]!.pid, seen[0]!.pid, 'An unchanged chat keeps its live process.');
  assert.equal(new Set(seen.slice(1).map(call => call.pid)).size, 5, 'Each change starts its own process.');
  assert.deepEqual(seen.slice(2).map(call => call.args.includes('--resume')), [false, false, false, false]);
  assert.equal(seen.length, 6);
  assert.equal(flag(seen[2]!.args, '--model'), 'fixture-model-b');
  for (const call of [...seen.slice(0, 2), ...seen.slice(3)]) assertDefault(call.args);
  assert.match(seen[3]!.prompt, /Previous Studio conversation[\s\S]*fixture three/);
  assert.equal(seen[4]!.cwd, folder);
  assert.match(seen[4]!.prompt, new RegExp('Chat folder chosen by the owner: ' + folder));
  assert.notEqual(seen[5]!.cwd, folder);
  assert.deepEqual(await readdir(folder), [], 'Studio writes nothing into the chosen folder.');
  await chatCall(app, 'studio.settings.set', { alwaysOn: false });
  await turn('seven');
  await turn('eight');
  const oneShot = (await calls(app.bin)).slice(6);
  assert.equal(new Set([seen[5]!.pid, ...oneShot.map(call => call.pid)]).size, 3);
  assert.throws(() => process.kill(seen[5]!.pid, 0), { code: 'ESRCH' }, 'The worker retires the previously live process.');
});

test('a chat folder that no longer exists is refused in words', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('codex');
  context.after(() => app.close());
  const reply = await send(app, { provider: 'codex', message: 'fixture', workingDirectory: join(app.bin, 'gone') });
  assert.match(reply, /The chat folder no longer exists\. Choose another folder\./);
});

test('the agents route lists models without paths, environment or credentials, to the owner only', { timeout: 40_000 }, async context => {
  process.env.ANTHROPIC_API_KEY = 'sk-fixture-secret';
  context.after(() => { delete process.env.ANTHROPIC_API_KEY; });
  const app = await subprocessFixture('claude', { personal: false });
  context.after(() => app.close());
  const response = await fetch(app.address + '/api/agents', { headers: ownerHeaders });
  const body = await response.text();
  assert.equal(response.status, 200, body);
  const { agents } = z.object({ agents: z.array(chatAgent) }).parse(JSON.parse(body));
  assert.deepEqual(agents.map(agent => agent.id).slice(0, 4), ['local', 'claude', 'codex', 'opencode']);
  assert.equal(agents.find(agent => agent.id === 'gemini')?.retiredReason, 'Consumer sign-in retired');
  const claude = agents.find(agent => agent.id === 'claude')!;
  assert.ok(claude.models?.some(model => model.id === 'sonnet'), body);
  assert.equal(claude.defaultModelResolution?.id, 'claude-fixture-9');
  assert.ok(claude.reasoningOptions?.length);
  assert.doesNotMatch(body, new RegExp([app.bin, process.env.HOME!, 'sk-fixture-secret', 'PATH', 'launchPath'].join('|')));
  const rescan = await app.post('/api/agents/rescan', {});
  assert.equal(rescan.status, 200);
  const refreshed = z.object({ agents: z.array(chatAgent) }).parse(await rescan.json());
  assert.equal(refreshed.agents.find(agent => agent.id === 'gemini')?.retiredReason, 'Consumer sign-in retired');
  await refusesOutsiders(app, [['GET', '/api/agents'], ['POST', '/api/agents/rescan'], ['POST', '/api/attachments?batch=' + randomUUID() + '&name=a.txt'],
    ['DELETE', '/api/attachments']]);
});
async function refusesOutsiders(app: HttpFixture, routes: string[][]) {
  for (const [method, path] of routes) {
    const headers = { 'content-type': 'application/json' };
    const body = method === 'GET' ? undefined : '{}';
    const foreign = await fetch(app.address + path, { method, body, headers: { ...headers, ...ownerHeaders, origin: 'https://example.invalid' } });
    assert.equal(foreign.status, 403, method + ' ' + path);
    const locked = await fetch(app.address + path, { method, body, headers });
    assert.equal(locked.status, 403, method + ' ' + path);
  }
}

async function upload(app: HttpFixture, name: string, { bytes, batch = randomUUID() }: { bytes: Uint8Array; batch?: string }) {
  const response = await fetch(app.address + '/api/attachments?batch=' + batch + '&name=' + encodeURIComponent(name), {
    method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/octet-stream' }, body: new Uint8Array(bytes),
  });
  assert.equal(response.status, 201, await response.clone().text());
  return z.object({ attachment: chatAttachment }).parse(await response.json()).attachment;
}
const png = () => sharp({ create: { width: 2, height: 2, channels: 3, background: '#123456' } }).png().toBuffer();
async function stored(root: string): Promise<string[]> {
  const entries = await readdir(join(root, 'chat-attachments'), { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile()).map(entry => entry.name);
}

test('the running reply reads and saves its own attachments, and they go when it ends', async context => {
  const root = await scratch(context, 'chat-files');
  const seen: unknown[] = [];
  let files: ChatAttachmentRef[] = [];
  let app: HttpFixture;
  const cli = recorder(async ({ turn }) => {
    if (seen.length) return;
    seen.push(await readFile(turn.attachments![1]!.path, 'utf8'));
    for (const file of files) seen.push(await agentCall(app, 'chat.attachment.read', { id: file.path }));
    seen.push(await agentCall(app, 'chat.attachment.save_to_library', { id: files[0]!.path }));
    seen.push(await app.host.dispatcher.call({ id: 'chat.attachment.read', input: { id: 'attachment:' + randomUUID() } }, 'agent'));
  });
  app = await fixture({ root, provider: cli.provider });
  const batch = randomUUID();
  files = [await upload(app, 'poster.png', { bytes: await png(), batch }), await upload(app, 'notes.txt', { bytes: Buffer.from('Use blue.'), batch })];
  assert.match(await send(app, { message: '', attachments: files }), /"status":"succeeded"/);
  assert.equal(seen[0], 'Use blue.');
  assert.match(JSON.stringify(seen[1]), /"type":"image","mimeType":"image\/png"/);
  assert.deepEqual(seen[2], { name: 'notes.txt', text: 'Use blue.' });
  assert.match(JSON.stringify(seen[3]), /"name":"poster.png"/);
  assert.equal((seen[4] as { ok: boolean }).ok, false);
  assert.deepEqual(cli.turns[0]!.attachments?.map(file => [file.id, file.name, file.kind]),
    [[files[0]!.path, 'poster.png', 'image'], [files[1]!.path, 'notes.txt', 'file']]);
  assert.deepEqual(await stored(root), []);
  const after = await app.host.dispatcher.call({ id: 'chat.attachment.read', input: { id: files[1]!.path } }, 'agent');
  assert.equal(after.ok, false);
  const rows = z.array(chatMessage).parse(await chatCall(app, 'chat.history', {}));
  assert.deepEqual(rows[0]!.attachments?.map(file => file.name), ['poster.png', 'notes.txt']);
  assert.match(await send(app, { message: 'again', attachments: files }), /An attachment is no longer available\. Attach it again\./);
  await send(app, { message: 'and now', model: 'opus' });
  // A fresh session is told which files the earlier messages had.
  assert.match(cli.turns.at(-1)!.history, /user: \[attached poster\.png, notes\.txt\]/);
  await app.close();
});

test('attachments go after a failed or stopped reply, when Studio closes, and unsent ones expire', async context => {
  const root = await scratch(context, 'chat-cleanup');
  let app: HttpFixture;
  const runId = randomUUID();
  const cli = recorder(async ({ turn, signal }) => {
    if (turn.message === 'fail') throw new Error('fixture failure');
    await chatCall(app, 'chat.stop', { id: runId });
    signal.throwIfAborted();
  });
  app = await fixture({ root, provider: cli.provider });
  assert.match(await send(app, { message: 'fail', attachments: [await upload(app, 'a.txt', { bytes: Buffer.from('a') })] }), /event: error/);
  assert.deepEqual(await stored(root), []);
  assert.match(await send(app, { message: 'stop', runId, attachments: [await upload(app, 'b.txt', { bytes: Buffer.from('b') })] }), /"status":"canceled"/);
  assert.deepEqual(await stored(root), []);
  await upload(app, 'unsent.txt', { bytes: Buffer.from('c') });
  await app.close();
  assert.deepEqual(await stored(root), []);
  const attachments = await createChatAttachments({ directory: join(root, 'expiry'), report: assert.fail });
  const batchId = randomUUID();
  const path = join(await attachments.store.createBatchDirectory({ batchId }), 'old.txt');
  await writeFile(path, 'old');
  await attachments.store.register({ input: { batchId, path, name: 'old.txt', kind: 'file', size: 3 } });
  await attachments.store.pruneExpired({}, { now: Date.now() });
  assert.equal(await readFile(path, 'utf8'), 'old');
  await attachments.store.pruneExpired({}, { now: Date.now() + 2 * 60 * 60_000 });
  await assert.rejects(readFile(path));
  await attachments.close();
});

test('the page uploader can take back what it uploaded', async context => {
  const root = await scratch(context, 'chat-delete');
  const app = await fixture({ root, provider: recorder().provider });
  const batchId = randomUUID();
  const file = await upload(app, 'a.txt', { bytes: Buffer.from('a'), batch: batchId });
  // Exactly the request Jini's uploader sends when part of a selection fails.
  const reply = await fetch(app.address + '/api/attachments', { method: 'DELETE',
    headers: { ...ownerHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ batchId, paths: [file.path] }) });
  assert.equal(reply.status, 204, await reply.clone().text());
  assert.deepEqual(await stored(root), []);
  await app.close();
});

test('a real CLI is told each attached file, and Codex also takes the image as an argument', { timeout: 40_000 }, async context => {
  const app = await subprocessFixture('codex');
  context.after(() => app.close());
  const file = await upload(app, 'poster.png', { bytes: await png() });
  assert.match(await send(app, { provider: 'codex', message: 'fixture look', attachments: [file] }), /"status":"succeeded"/);
  const [call] = await calls(app.bin);
  assert.match(call!.prompt, /chat\.attachment\.read[\s\S]*image "poster\.png"/);
  assert.ok(call!.prompt.includes('(id ' + file.path + ', path '));
  // The app server takes the image with the turn rather than as an `-i` argument.
  assert.ok(call!.args.includes('app-server'), call!.args.join(' '));
  assert.equal(call!.images?.length, 1);
  assert.match(call!.images![0]!, /\.png$/);
});

test('the folder chooser says why it is missing, and returns the picked folder', async context => {
  const root = await scratch(context, 'chat-picker');
  const missing: FolderPicker = { available: false, pick: async () => null };
  let app = await fixture({ root, provider: recorder().provider, folderPicker: missing });
  const status = z.object({ available: z.boolean(), reason: z.string().optional(), exists: z.boolean().optional(), recent: z.array(z.string()) });
  const off = status.parse(await agentCall(app, 'chat.folder.status', { directory: join(root, 'gone') }));
  assert.equal(off.available, false);
  assert.match(off.reason!, /No folder chooser on this computer/);
  assert.equal(off.exists, false);
  const refused = await app.host.dispatcher.call({ id: 'chat.folder.pick', input: {} }, 'owner');
  assert.deepEqual(refused, { ok: false, code: 'unavailable', message: off.reason });
  await app.close();
  let finish: (path: string) => void = () => {};
  const picker: FolderPicker = { available: true, pick: () => new Promise<string>(done => { finish = done; }) };
  app = await fixture({ root, provider: recorder().provider, folderPicker: picker });
  const first = chatCall(app, 'chat.folder.pick', {});
  await delay(20);
  const busy = await app.host.dispatcher.call({ id: 'chat.folder.pick', input: {} }, 'owner');
  assert.ok(!busy.ok && busy.code === 'busy');
  finish(root);
  assert.deepEqual(await first, { path: root });
  await change(app, { folder: root });
  assert.deepEqual(status.parse(await chatCall(app, 'chat.folder.status', { directory: root })), { available: true, exists: true, recent: [root] });
  await app.close();
});

test('the folder chooser inherits no credentials', () => {
  assert.deepEqual(dialogEnvironment({ DISPLAY: ':0', HOME: '/home/a', LANG: 'C', EXAMPLE_API_KEY: 'k', XDG_SESSION_TYPE: 'x11' }),
    { DISPLAY: ':0', HOME: '/home/a', LANG: 'C', XDG_SESSION_TYPE: 'x11' });
});

test('a chooser returns its folder, a cancel reads as exit 1 and a missing display as a failure', { skip: process.platform === 'win32' }, async () => {
  const run = chooserRunner({ DISPLAY: ':0', EXAMPLE_API_KEY: 'k' });
  const options = { timeout: 5_000, maxBuffer: 1024, encoding: 'utf8' as const };
  assert.equal((await run('/bin/sh', ['-c', 'printf "%s" "/tmp/a folder$EXAMPLE_API_KEY"'], options)).stdout, '/tmp/a folder');
  await assert.rejects(run('/bin/sh', ['-c', 'exit 1'], options), { code: 1, killed: false });
  await assert.rejects(run('/bin/sh', ['-c', 'echo "cannot open display: :0" >&2; exit 1'], options), { code: 2 });
});
