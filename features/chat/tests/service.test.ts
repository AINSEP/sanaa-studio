import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatEvent, ChatMessage, Conversation } from '@sanaa/contracts';
import type { ChatHistory, ChatProvider, ChatSelection, Turn } from '../src/ports.js';
import { createChat } from '../src/service.js';

const conversation: Conversation = { id: 'conversation-1', title: 'Existing', messageCount: 0, updatedAt: 0 };
const MARKER = '…[earlier context omitted]';

function fakeHistory(overrides: Partial<ChatHistory> = {}) {
  const saved: ChatMessage[] = [];
  const history: ChatHistory = {
    list: async () => [],
    get: async () => conversation,
    create: async () => conversation,
    rename: async () => conversation,
    delete: async () => {},
    messages: async () => [],
    recent: async () => [],
    save: async (_conversationId, message) => { saved.push(message); return message; },
    session: async () => undefined,
    setSession: async () => {},
    ...overrides,
  };
  return { history, saved };
}

function fakeProvider(run: ChatProvider['run']): ChatProvider {
  return { inventory: async () => [], run };
}

function serviceWith(required: { history: ChatHistory; provider: ChatProvider; report?: (error: unknown) => string; selection?: ChatSelection }) {
  let next = 0;
  return createChat({
    history: required.history, provider: required.provider, selection: required.selection, report: required.report ?? (() => 'ERR-NONE'),
    id: () => 'id-' + (next += 1), token: () => 'a'.repeat(64), now: () => 1_000,
  });
}

async function until<T>(read: () => T | undefined): Promise<T> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Timed out waiting for the chat run.');
}

test('a raw provider failure keeps its incident id in the saved reply', async () => {
  const { history, saved } = fakeHistory();
  const provider = fakeProvider(async () => { throw new Error('raw provider failure'); });
  const service = serviceWith({ history, provider, report: () => 'ERR-TEST' });
  await service.start({ message: 'Hello', provider: 'local' });
  const failed = await until(() => saved.find(row => row.runStatus === 'failed'));
  assert.match(failed.content, /ERR-TEST/);
  assert.match(failed.content, /could not complete this reply/);
});

test('history carries tool use ids, failed results and unmatched tool uses', async () => {
  const events: ChatEvent[] = [
    { kind: 'tool_use', id: 'tool-1', name: 'search', input: { query: 'canvas' } },
    { kind: 'tool_result', toolUseId: 'tool-1', content: 'engine exploded', isError: true },
    { kind: 'tool_use', id: 'tool-2', name: 'read', input: { path: '/library' } },
  ];
  const rows: ChatMessage[] = [{ id: 'old', role: 'assistant', content: 'Earlier work', agentId: 'claude', runStatus: 'succeeded', events }];
  const { history } = fakeHistory({ recent: async () => rows });
  let captured: Turn | undefined;
  const provider = fakeProvider(async ({ turn, emit }) => { captured = turn; emit({ kind: 'text', text: 'ok' }); return {}; });
  const service = serviceWith({ history, provider });
  await service.start({ message: 'Next', provider: 'local' });
  const turn = await until(() => captured);
  assert.match(turn.history, /tool-1/);
  assert.match(turn.history, /tool-2/);
  assert.match(turn.history, /failed/);
});

test('history beyond the row or character budget starts with an omission marker and stays bounded', async () => {
  const rows: ChatMessage[] = Array.from({ length: 30 }, (_, index) => ({
    id: 'row-' + index, role: 'assistant', content: 'x'.repeat(800), agentId: 'claude', runStatus: 'succeeded',
  }));
  const { history } = fakeHistory({ recent: async () => rows });
  let captured: Turn | undefined;
  const provider = fakeProvider(async ({ turn, emit }) => { captured = turn; emit({ kind: 'text', text: 'ok' }); return {}; });
  const service = serviceWith({ history, provider });
  await service.start({ message: 'Next', provider: 'local' });
  const turn = await until(() => captured);
  assert.ok(turn.history.startsWith(MARKER), turn.history.slice(0, 80));
  assert.ok(turn.history.length <= 12_000, String(turn.history.length));
});

test('a selection made while startup restores the saved one is kept', async () => {
  let release = (_value: 'claude') => {};
  const stored = new Promise<'claude'>(resolve => { release = resolve; });
  const selection: ChatSelection = { read: () => stored, save: async () => {} };
  const service = serviceWith({ history: fakeHistory().history, provider: fakeProvider(async () => ({})), selection });
  const startup = service.inventory({ refresh: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await service.select('codex'), { selected: 'codex' });
  release('claude');
  assert.equal((await startup).selected, 'codex');
  assert.equal((await service.inventory({ refresh: false })).selected, 'codex');
});

test('a selection that fails to save leaves the previous one in place', async () => {
  const selection: ChatSelection = { read: async () => 'claude', save: async () => { throw new Error('disk full'); } };
  const service = serviceWith({ history: fakeHistory().history, provider: fakeProvider(async () => ({})), selection });
  assert.equal((await service.inventory({ refresh: false })).selected, 'claude');
  await assert.rejects(service.select('codex'), /disk full/);
  assert.equal((await service.inventory({ refresh: false })).selected, 'claude');
});
