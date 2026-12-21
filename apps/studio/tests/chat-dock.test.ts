import assert from 'node:assert/strict';
import test from 'node:test';
import { replyState } from '../src/shared/chat-reply.js';
import { createApi } from '../src/shared/api.js';
import { makeChatTransport } from '../src/shared/chat-transport.js';
import { deleteConversations } from '../src/shared/chat-conversations.js';
import { parseDisplay } from '../src/shared/chat-display.js';
import { readPageSnapshot, recordPageSnapshot, showPageSnapshot } from '../src/shared/page-snapshot.js';

test('dock restores only supported display options and keeps Studio defaults for invalid storage', () => {
  const saved = { toolCallDisplay: 'hidden', showUsageLine: true, showThinking: true };
  assert.deepEqual(parseDisplay(JSON.stringify({ ...saved, disabled: true })), saved);
  for (const raw of ['{', 'null', JSON.stringify({ ...saved, toolCallDisplay: 'unknown' })]) {
    assert.deepEqual(parseDisplay(raw), { toolCallDisplay: 'collapsed', showUsageLine: false, showThinking: false });
  }
});

test('cleanup sends each confirmed ID once through the owner delete tool', async () => {
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  const calls: unknown[] = [];
  const api = createApi(async (path, init) => {
    assert.equal(path, '/api/tools/call');
    calls.push(JSON.parse(String(init?.body)));
    return Response.json({ ok: true, value: { deleted: true } });
  });
  const deleted: string[] = [];
  await deleteConversations(api, [], deleted);
  await deleteConversations(api, [...ids, ...ids], deleted);
  assert.deepEqual(calls, ids.map(id => ({ id: 'chat.conversation.delete', input: { id } })));
  assert.deepEqual(deleted, ids);
});

test('cleanup stops at a refusal and retains completed deletes and the original failure', async () => {
  let requests = 0;
  const failure = { ok: false, code: 'busy', message: 'Still running' };
  const api = createApi(async () => Response.json(++requests === 1 ? { ok: true, value: { deleted: true } } : failure));
  const deleted: string[] = [];
  await assert.rejects(deleteConversations(api, ['first', 'second', 'third'], deleted), failure);
  assert.equal(requests, 2);
  assert.deepEqual(deleted, ['first']);
});

test('only the latest completed reply can offer continuation at an explicit step cap', () => {
  const message = { id: 'reply', role: 'assistant', content: 'Part one', runStatus: 'succeeded' } as const;
  const capped = { ...message, events: [{ kind: 'usage', stopReason: 'max_tool_turns' } as const] };
  assert.equal(replyState([capped]), 'capped');
  assert.equal(replyState([{ ...message, events: [{ kind: 'status', label: 'Limit', code: 'max_tool_turns' }] }]), 'capped');
  for (const runStatus of ['failed', 'canceled', 'running'] as const) {
    assert.equal(replyState([{ ...capped, runStatus }]), 'normal');
  }
  assert.equal(replyState([capped, { ...message, id: 'next' }]), 'normal');
  assert.equal(replyState([{ ...message, content: 'max_tool_turns' }]), 'normal');
});

test('pending Studio decisions remain visible even when tools are hidden', () => {
  const approval = { kind: 'tool_use', id: 'a', name: 'studio_approval', input: {} } as const;
  const message = { id: 'reply', role: 'assistant', content: '', runStatus: 'running' } as const;
  assert.equal(replyState([{ ...message, events: [approval] }]), 'approval');
  assert.equal(replyState([{ ...message, events: [approval, { kind: 'tool_result', toolUseId: 'a', content: 'ok', isError: false }] }]), 'normal');
});

test('the page snapshot lasts as long as its view and an older view cannot clear a newer one', () => {
  const library = { route: '/library', selectedIds: [], folderId: null };
  const forgetLibrary = recordPageSnapshot(library);
  assert.deepEqual(readPageSnapshot(), library);
  const forgetFonts = recordPageSnapshot({ route: '/fonts', selectedIds: [] });
  forgetLibrary();
  assert.equal(readPageSnapshot()?.route, '/fonts');
  forgetFonts();
  assert.equal(readPageSnapshot(), undefined);
});

test('a view hidden behind a shell page sends no snapshot until it is shown again', t => {
  t.after(recordPageSnapshot({ route: '/library', selectedIds: [] }));
  showPageSnapshot(false);
  assert.equal(readPageSnapshot(), undefined);
  showPageSnapshot(true);
  assert.equal(readPageSnapshot()?.route, '/library');
});

test('a message still sends with an over-long selection cut short, or without a snapshot that does not fit', async () => {
  const selectedIds = Array.from({ length: 101 }, () => crypto.randomUUID());
  const sent: { page?: unknown }[] = [];
  const api = createApi(async (_path, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response('event: end\ndata: {"status":"succeeded"}\n\n', { headers: { 'content-type': 'text/event-stream' } });
  });
  const transport = makeChatTransport({ api, refresh: () => undefined, t: key => key });
  for (const page of [{ route: '/canvas', selectedIds }, { route: 'Holiday photos', selectedIds: [] }]) {
    await new Promise<void>((resolve, reject) => {
      void transport.startRun({ history: [{ id: 'user', role: 'user', content: 'Hello' }], context: { page },
        signal: new AbortController().signal }, { onEvent: () => undefined, onDone: () => resolve(), onError: reject });
    });
  }
  assert.deepEqual(sent.map(body => body.page), [{ route: '/canvas', selectedIds: selectedIds.slice(0, 100) }, undefined]);
});
