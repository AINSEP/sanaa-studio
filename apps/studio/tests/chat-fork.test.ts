import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessage, Conversation } from '@sanaa/contracts';
import { createApi } from '../src/shared/api.js';
import { useChatFork } from '../src/shared/chat-fork.js';
import { runHook } from './run-hook.js';

const source = '00000000-0000-4000-8000-000000000001';
const created = '00000000-0000-4000-8000-000000000002';

function transcript(turns: number): ChatMessage[] {
  return Array.from({ length: turns }, (_, turn) => [
    { id: 'u' + turn, role: 'user' as const, content: 'question ' + turn },
    { id: 'a' + turn, role: 'assistant' as const, content: 'answer ' + turn },
  ]).flat();
}

/** Studio's conversation tools, recording each call. `refuse` names one that fails. */
function host(messages: ChatMessage[], refuse?: string) {
  const calls: { id: string; input: Record<string, unknown> }[] = [];
  const adopted: Conversation[] = [];
  const row = { id: created, title: null, messageCount: 0, updatedAt: 0 };
  const api = createApi(async (_path, init) => {
    const call = JSON.parse(String(init?.body)) as (typeof calls)[number];
    calls.push(call);
    if (call.id === refuse) return Response.json({ ok: false, code: 'busy', message: 'Busy.' });
    const value = call.id === 'chat.conversation.seed' ? { seeded: true } : { ...row, title: call.input.title ?? null };
    return Response.json({ ok: true, value });
  });
  const chats = { active: { id: source, messages }, adopt: async (next: Conversation) => { adopted.push(next); } };
  const seen: ChatMessage[][] = [];
  const hook = runHook(() => useChatFork({ api, chats: chats as never, onMessagesChange: next => { seen.push(next as ChatMessage[]); } }));
  return { hook, calls, adopted, seen };
}

test('splitting a long saved chat seeds a new one with it up to that reply and shows it', async () => {
  const { hook, calls, adopted } = host(transcript(40));
  await hook.current.onForkFromMessage({ sessionId: source, messageId: 'a30' });
  assert.deepEqual(calls.map(call => call.id), ['chat.conversation.create', 'chat.conversation.rename', 'chat.conversation.seed']);
  assert.deepEqual(calls[1]!.input, { id: created, title: 'Continue: question 0' });
  assert.equal(calls[2]!.input.conversationId, created);
  const content = String(calls[2]!.input.content);
  assert.equal(calls[2]!.input.sourceConversationId, source, 'The split chat inherits its source\'s settings.');
  assert.match(content, /Assistant: answer 30/);
  assert.doesNotMatch(content, /question 31/);
  assert.deepEqual(adopted.map(row => row.id), [created]);
  hook.unmount();
});

test('a new chat splits from the replies the pane has shown since it opened', async () => {
  const { hook, calls, seen } = host([]);
  hook.current.onMessagesChange(transcript(1));
  assert.deepEqual(seen, [transcript(1)]);
  await hook.current.onForkFromMessage({ sessionId: source, messageId: 'a0' });
  assert.match(String(calls.at(-1)!.input.content), /Assistant: answer 0/);
  hook.unmount();
});

test('a split that cannot be saved removes the empty chat and says so', async () => {
  const { hook, calls, adopted } = host(transcript(1), 'chat.conversation.seed');
  await hook.current.onForkFromMessage({ sessionId: source, messageId: 'a0' });
  await hook.settle();
  assert.deepEqual(calls.filter(call => call.id === 'chat.conversation.delete').map(call => call.input), [{ id: created }]);
  assert.equal(calls.at(-1)!.id, 'chat.conversation.delete');
  assert.deepEqual(adopted, []);
  assert.equal(hook.current.error?.message, 'Could not open the new chat. Please try again.');
  hook.unmount();
});
