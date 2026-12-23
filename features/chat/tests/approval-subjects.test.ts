import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessage } from '@sanaa/contracts';
import { agentMessage } from '../src/approval-events.js';
import { deleteChat, sendMessage } from '../src/approval-subjects.js';
import { promptHistory } from '../src/prompt-history.js';

const chats = { list: async () => [{ id: 'chat-1', title: 'Holiday plans' }] as never };

test('deleting a chat names it, or says it could not be looked up', async () => {
  assert.deepEqual(await deleteChat(chats, { id: 'chat-1' }),
    { sentence: 'Permanently delete the chat {chat}?', values: { chat: 'Holiday plans' }, covers: ['id'] });
  assert.deepEqual(await deleteChat(chats, { id: 'other' }),
    { sentence: 'Permanently delete a chat that could not be looked up (ID {id})?', values: { id: 'other' }, covers: [] });
});

test('sending a message puts the whole message in the sentence', async () => {
  const message = 'x'.repeat(5000);
  const fresh = await sendMessage(chats, { message });
  assert.deepEqual([fresh.sentence, fresh.values], ['Send this message to the assistant: {message}', { message }]);
  const named = await sendMessage(chats, { message, conversationId: 'chat-1' });
  assert.deepEqual(named.values, { chat: 'Holiday plans', message });
  const unknown = await sendMessage(chats, { message, conversationId: 'other' });
  assert.match(unknown.sentence, /could not be looked up/);
  assert.deepEqual([unknown.values, unknown.covers], [{ id: 'other', message }, []]);
});

test('a saved card reaches an agent without the sentence, in history and in the next prompt', () => {
  const input = { id: 'card-1', tool: 'project.delete', input: { id: 'project-1' },
    subject: { sentence: 'Delete the video project {project}?', values: { project: 'Beach trip' }, complete: true } };
  const message = { id: 'message-1', role: 'assistant', content: 'Waiting for your answer.',
    events: [{ kind: 'tool_use', id: 'card-1', name: 'studio_approval', input }] } as unknown as ChatMessage;
  const read = JSON.stringify(agentMessage(message));
  assert.ok(read.includes('project-1') && !read.includes('Beach trip'), read);
  const prompt = promptHistory([message], 'current');
  assert.ok(prompt.includes('project-1') && !prompt.includes('Beach trip'), prompt);
  assert.ok(JSON.stringify(message).includes('Beach trip'), 'The saved card keeps its sentence.');
});
