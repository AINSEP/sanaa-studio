import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, writeFile, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { threadDirectory } from '@sanaa/chat-agent';
import { chatAttachment, chatMessage } from '@sanaa/contracts';
import { z } from 'zod';
import { chatCall, fixture, nativeTurn, ownerHeaders, spoken, subprocessFixture } from './fixtures/chat-host.js';

test('a native logo without a save call reaches the Library once and the receipt survives reload', { timeout: 45_000 }, async t => {
  const app = await subprocessFixture();
  t.after(app.close);
  const reply = await nativeTurn(app, 'codex', 'Draw a fixture logo');
  assert.match(spoken(reply), /first logo/);
  assert.equal((await app.host.library.counts({})).all, 1);
  assert.match(spoken(reply), /Library.*Generated\.svg/);
  const messages = z.array(chatMessage).parse(await chatCall(app, 'chat.history', {}));
  assert.equal(messages.at(-1)?.content, spoken(reply));
  await nativeTurn(app, 'codex', 'Continue fixture');
  assert.equal((await app.host.library.counts({})).all, 1);
});

test('a turn files new audio and video, ignoring previous files and a renamed copy of the attachment', async t => {
  const root = await mkdtemp(resolve('.cache/chat-output-'));
  const dir = join(root, 'agent-state', threadDirectory);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'original.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"/>');
  const app = await fixture({ root, provider: { inventory: async () => [], async run({ turn, emit }) {
    await copyFile(turn.attachments![0]!.path, join(dir, 'renamed.svg'));
    await mkdir(join(dir, 'renders'));
    await writeFile(join(dir, 'renders', 'clip.mp4'), '....ftypisom');
    await writeFile(join(dir, 'sound.wav'), 'RIFF....WAVE');
    await writeFile(join(dir, 'broken.png'), 'unfinished');
    emit({ kind: 'text', text: 'Ready.' });
    return {};
  } } });
  t.after(async () => { await app.close(); await rm(root, { recursive: true }); });
  const upload = await fetch(app.address + '/api/attachments?name=owner.svg&batch=' + randomUUID(), {
    method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/octet-stream' },
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="5" height="6"/>',
  });
  const { attachment } = z.object({ attachment: chatAttachment }).parse(await upload.json());
  const reply = spoken(await (await app.post('/api/chat', { provider: 'codex', message: 'Render', attachments: [attachment] })).text());
  assert.match(reply, /Ready/);
  assert.equal((await app.host.library.counts({})).all, 2);
  assert.match(reply, /Library.*Generated\.mp4/);
  assert.match(reply, /Generated\.wav/);
  assert.match(reply, /could not save/i);
  assert.doesNotMatch(reply, /owner|renamed|original|broken/);
  assert.equal((await readdir(join(root, 'blobs'))).length, 2, 'Only the two generated files occupy Library storage.');
});


test('two native conversations can both create logo.svg without sharing their output folder', { timeout: 60_000 }, async t => {
  const app = await subprocessFixture();
  t.after(app.close);
  const draw = async () => {
    const { id: conversationId } = z.object({ id: z.uuid() }).parse(await chatCall(app, 'chat.conversation.create', {}));
    return spoken(await (await app.post('/api/chat', { conversationId, provider: 'codex', message: 'Draw a fixture logo' })).text());
  };
  const replies = await Promise.all([draw(), draw()]);
  assert.equal((await app.host.library.counts({})).all, 2);
  for (const reply of replies) assert.match(reply, /Library.*Generated\.svg/);
});

test('an owner folder contributes only the assigned output, even with a simultaneous manual save', async t => {
  const root = await mkdtemp(resolve('.cache/chat-folder-output-'));
  const workingDirectory = join(root, 'work');
  await mkdir(workingDirectory);
  const svg = (width: number) => '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="4"/>';
  let address = '';
  const app = await fixture({ root, provider: { inventory: async () => [], async run({ turn, emit }) {
    const prefix = 'studio-output-' + turn.id;
    await mkdir(join(workingDirectory, prefix));
    await writeFile(join(workingDirectory, 'owner.svg'), svg(20));
    await writeFile(join(workingDirectory, prefix, 'one.svg'), svg(30));
    await writeFile(join(workingDirectory, prefix, 'two.svg'), svg(40));
    const response = await fetch(address + '/mcp', { method: 'POST',
      headers: { authorization: 'Bearer ' + turn.token, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_delegated_tool',
        arguments: { toolId: 'asset.save_generated', input: { path: prefix + '/one.svg' } } } }) });
    assert.match(await response.text(), /Generated\.svg/);
    emit({ kind: 'text', text: 'Finished both.' });
    return {};
  } } });
  address = app.address;
  t.after(async () => { await app.close(); await rm(root, { recursive: true }); });
  const reply = spoken(await (await app.post('/api/chat', { provider: 'codex', workingDirectory, message: 'Draw' })).text());
  assert.match(reply, /Finished both/);
  assert.match(reply, /Library.*Generated\.svg, Generated\.svg/);
  assert.equal((await app.host.library.counts({})).all, 2);
});

test('a staged CLI picture reaches the stream and history once across resumes', { timeout: 45_000 }, async t => {
  const app = await subprocessFixture();
  t.after(app.close);
  const wire = await nativeTurn(app, 'codex', 'Draw a native fixture');
  assert.match(wire, /"url":"\/api\/assets\//);
  const messages = z.array(chatMessage).parse(await chatCall(app, 'chat.history', {}));
  const picture = messages.at(-1)?.events?.find(event => event.kind === 'tool_result');
  assert.equal(picture?.media?.[0]?.mimeType, 'image/png');
  const next = await nativeTurn(app, 'codex', 'Continue fixture');
  assert.doesNotMatch(next, /"url":"\/api\/assets\//);
  assert.equal((await app.host.library.counts({})).all, 1);
});
