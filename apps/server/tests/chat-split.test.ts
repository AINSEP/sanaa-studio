import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { buildForkSeed, planMessageFork } from '@jini-ai/chat/core';
import type { ChatProvider } from '@sanaa/chat';
import { chatMessage, conversation, type ChatEvent, type ChatMessage } from '@sanaa/contracts';
import { z } from 'zod';
import { chatCall, fixture, type HttpFixture } from './fixtures/chat-host.js';

const cost: ChatEvent = { kind: 'usage', inputTokens: 3, outputTokens: 2, costUsd: 0.02, cumulativeCostUsd: 0.5,
  costSessionId: 'session-1', durationMs: 1200 };

/** Answers each turn with a long reply and the next usage event, and keeps the context it was given. */
function recordingCli(usage: ChatEvent[]) {
  const context: string[] = [];
  const provider: ChatProvider = {
    inventory: async () => [],
    run: async ({ turn, emit }) => {
      context.push(turn.history);
      emit({ kind: 'text', text: 'Reply to ' + turn.message + ' ' + 'detail '.repeat(300) });
      const next = usage.shift();
      if (next) emit(next);
      return {};
    },
  };
  return { provider, context };
}

async function transcript(app: HttpFixture, conversationId: string) {
  return z.array(chatMessage).parse(await chatCall(app, 'chat.history', { conversationId }));
}

/** Send a message and wait until its reply is saved. */
async function send(app: HttpFixture, conversationId: string, message: string) {
  await chatCall(app, 'chat.send', { conversationId, message, provider: 'claude' });
  for (let look = 0; look < 500; look += 1) {
    const rows = await transcript(app, conversationId);
    if (rows.at(-1)?.runStatus === 'succeeded') return rows;
    await delay(10);
  }
  throw new Error('The reply did not finish.');
}

async function newChat(app: HttpFixture) {
  return conversation.parse(await chatCall(app, 'chat.conversation.create', {})).id;
}

/** What Jini's split arrow does: plan from the transcript, then seed a new conversation. */
async function split(app: HttpFixture, messages: ChatMessage[]) {
  const id = await newChat(app);
  const plan = planMessageFork({ messages, messageId: messages.at(-1)!.id });
  await chatCall(app, 'chat.conversation.seed', { conversationId: id, content: buildForkSeed({ summary: plan.summary, conversationId: id }).content });
  return id;
}

async function withApp(provider: ChatProvider, work: (app: HttpFixture) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'studio-split-'));
  const app = await fixture({ root, provider });
  try { await work(app); }
  finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
}

test('a chat split from a long chat, or from a new one, gives its first turn the earlier chat', async () => {
  const cli = recordingCli([]);
  await withApp(cli.provider, async app => {
    const long = await newChat(app);
    let rows: ChatMessage[] = [];
    for (let turn = 1; turn <= 8; turn += 1) rows = await send(app, long, 'question ' + turn);
    const forked = await split(app, rows);
    await send(app, forked, 'carry on');
    const seen = cli.context.at(-1)!;
    assert.match(seen, /Earlier conversation excerpts/);
    assert.match(seen, /You: question 8/);
    assert.match(seen, /Assistant: Reply to question 8/);
    assert.ok(seen.length <= 12_000);

    const short = await newChat(app);
    await send(app, await split(app, await send(app, short, 'only question')), 'and then');
    assert.match(cli.context.at(-1)!, /You: only question/);

    const refused = await app.host.dispatcher.call({ id: 'chat.conversation.seed', input: { conversationId: short, content: 'rewrite' } }, 'owner');
    assert.equal(refused.ok, false);
    const missing = await app.host.dispatcher.call({ id: 'chat.conversation.seed', input: { conversationId: randomUUID(), content: 'x' } }, 'owner');
    assert.equal(missing.ok, false);
  });
});

test('reported cost and time survive storage, and a reply without them reads back with none', async () => {
  const bare: ChatEvent = { kind: 'usage', inputTokens: 3, outputTokens: 2 };
  await withApp(recordingCli([bare, cost]).provider, async app => {
    const id = await newChat(app);
    await send(app, id, 'first');
    const rows = await send(app, id, 'second');
    const usage = rows.map(row => row.events?.find(event => event.kind === 'usage')).filter(Boolean);
    assert.deepEqual(usage, [bare, cost]);
  });
});

test('a person\'s own words about a session stay as typed, while a key is masked before it is saved or sent', async () => {
  // Made up, and built here so that no key-shaped text sits in the source.
  const value = 'q7Zr2mK9'.repeat(4);
  await withApp(recordingCli([]).provider, async app => {
    const id = await newChat(app);
    const plain = ['session: blue', 'session: morning', 'Training session: 5 sets'];
    let rows: ChatMessage[] = [];
    for (const words of [...plain, 'my key is sk-' + value, 'session: ' + value]) rows = await send(app, id, words);
    const sent = rows.filter(row => row.role === 'user').map(row => row.content);
    assert.deepEqual(sent.slice(0, plain.length), plain);
    assert.deepEqual(sent.slice(plain.length), ['my key is [token removed]', 'session: [token removed]']);
    // The stand-in model repeats what it was given, so its replies show that the key never reached it.
    const replies = rows.filter(row => row.role === 'assistant').map(row => row.content);
    assert.ok(replies[0]!.startsWith('Reply to session: blue '));
    assert.ok(!JSON.stringify(rows).includes(value));
  });
});
