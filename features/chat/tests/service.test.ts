import { createStreamingRedactor } from '@jini-ai/core/redaction';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chatEvent, Refusal, CliFailure, SessionLost, type ChatEvent, type ChatMessage, type Conversation } from '@sanaa/contracts';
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
    keepSession: async () => {},
    ...overrides,
  };
  return { history, saved };
}

function fakeProvider(run: ChatProvider['run']): ChatProvider {
  return { inventory: async () => [], run };
}

function serviceWith(required: { deadline?: Parameters<typeof createChat>[0]['deadline']; history: ChatHistory; provider: ChatProvider; report?: (error: unknown) => string; selection?: ChatSelection }) {
  let next = 0;
  return createChat({
    deadline: required.deadline, history: required.history, provider: required.provider, selection: required.selection, report: required.report ?? (() => 'ERR-NONE'),
    redactReply: token => createStreamingRedactor({ vendorKeys: true, exactSecrets: [token], marker: '[redacted]' }),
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

test('fifteen quiet minutes keep the partial text and explain how to continue', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { history, saved } = fakeHistory();
  let begin!: () => void;
  const started = new Promise<void>(resolve => { begin = resolve; });
  const provider = fakeProvider(async ({ signal, emit }) => {
    emit({ kind: 'text', text: 'Partial reply' });
    begin();
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    signal.throwIfAborted();
    return {};
  });
  const service = serviceWith({ history, provider });
  await service.start({ message: 'Hello', provider: 'local' });
  await started;
  context.mock.timers.tick(15 * 60_000);
  context.mock.timers.reset();
  const failed = await until(() => saved.find(row => row.runStatus === 'failed'));
  assert.match(failed.content, /Partial reply\s+The reply stopped after 15 minutes with no activity.*finished work.*Send another message to continue/i);
  assert.doesNotMatch(failed.content, /job/i);
});

test('a raw provider failure keeps its incident id in the saved reply', async () => {
  const { history, saved } = fakeHistory();
  const provider = fakeProvider(async () => { throw new Error('raw provider failure'); });
  const service = serviceWith({ history, provider, report: () => 'ERR-TEST' });
  await service.start({ message: 'Hello', provider: 'local' });
  const failed = await until(() => saved.find(row => row.runStatus === 'failed'));
  assert.match(failed.content, /ERR-TEST/);
  assert.match(failed.content, /could not complete this reply/);
});

test('a failed CLI run records its detail and shows only the plain sentence and a reference', async () => {
  const { history, saved } = fakeHistory();
  const reported: unknown[] = [];
  const provider = fakeProvider(async () => { throw new CliFailure('The CLI exited with code 1.', 'exit 1 | socket hang up'); });
  const service = serviceWith({ history, provider, report: error => { reported.push(error); return 'ERR-CLI'; } });
  await service.start({ message: 'Hello', provider: 'local' });
  const failed = await until(() => saved.find(row => row.runStatus === 'failed'));
  assert.equal(failed.content, 'The CLI exited with code 1. Reference ERR-CLI.');
  assert.deepEqual(reported.map(error => error instanceof Error && error.message), ['exit 1 | socket hang up']);
});

async function projectedHistory(events: ChatEvent[], content = '') {
  const row: ChatMessage = { id: 'old', role: 'assistant', content, agentId: 'claude', runStatus: 'succeeded', events };
  const { history } = fakeHistory({ recent: async () => [row] });
  let captured: Turn | undefined;
  const provider = fakeProvider(async ({ turn, emit }) => { captured = turn; emit({ kind: 'text', text: 'ok' }); return {}; });
  await serviceWith({ history, provider }).start({ message: 'Next', provider: 'local' });
  return (await until(() => captured)).history;
}

test('history keeps distinct success and failure bodies with their tool IDs and marks unmatched calls', async () => {
  const history = await projectedHistory([
    { kind: 'tool_use', id: 'tool-1', name: 'search', input: { query: 'canvas' } },
    { kind: 'tool_result', toolUseId: 'tool-1', content: 'engine exploded', isError: true },
    { kind: 'tool_use', id: 'tool-2', name: 'read', input: { path: '/library' } },
    { kind: 'tool_result', toolUseId: 'tool-2', content: 'found the cover', isError: false },
    { kind: 'tool_use', id: 'tool-3', name: 'read', input: { path: '/pending' } },
  ], 'Earlier work');
  assert.equal(history, 'assistant: Earlier work tool_use search [tool-1] {"query":"canvas"} tool_result [tool-1] failed engine exploded ' +
    'tool_use read [tool-2] {"path":"/library"} tool_result [tool-2] ok found the cover ' +
    'tool_use read [tool-3] {"path":"/pending"} [partial tool interaction]');
});

test('oversized history fits recent correlated pairs before newer unmatched calls', async () => {
  const calls: ChatEvent[] = Array.from({ length: 600 }, (_, index) =>
    ({ kind: 'tool_use', id: 'tool-' + index, name: 'read', input: { index } }));
  const results: ChatEvent[] = Array.from({ length: 600 }, (_, index) =>
    ({ kind: 'tool_result', toolUseId: 'tool-' + index, content: 'result ' + index + ' ' + 'x'.repeat(185), isError: false }));
  const unmatched: ChatEvent[] = Array.from({ length: 600 }, (_, index) =>
    ({ kind: 'tool_use', id: 'unfinished-' + index, name: 'read', input: { index } }));
  const history = await projectedHistory([...calls, ...results, ...unmatched]);
  assert.ok(history.startsWith(MARKER + '\nassistant: '));
  assert.ok(history.length <= 120_000);
  assert.ok(history.includes('tool_use read [tool-599] {"index":599} tool_result [tool-599] ok result 599 ' + 'x'.repeat(185)));
  assert.doesNotMatch(history, /\[tool-0\]/);
  const callIds = [...history.matchAll(/tool_use read \[(tool-\d+)\]/g)].map(match => match[1]);
  const resultIds = [...history.matchAll(/tool_result \[(tool-\d+)\] ok/g)].map(match => match[1]);
  assert.deepEqual(callIds, resultIds);
});

test('history preserves whole emoji at assistant text, tool input and result limits', async () => {
  const history = await projectedHistory([
    { kind: 'tool_use', id: 'cut', name: 'read', input: 'b'.repeat(118) + '😀tail' },
    { kind: 'tool_result', toolUseId: 'cut', content: 'c'.repeat(199) + '😀tail', isError: false },
    { kind: 'tool_use', id: 'kept', name: 'read', input: 'b'.repeat(117) + '😀tail' },
    { kind: 'tool_result', toolUseId: 'kept', content: 'c'.repeat(198) + '😀tail', isError: false },
  ], 'a'.repeat(1499) + '😀tail');
  assert.equal(history, MARKER + '\nassistant: ' + 'a'.repeat(1499) + '… tool_use read [cut] "' + 'b'.repeat(118) +
    '… tool_result [cut] ok ' + 'c'.repeat(199) + '… tool_use read [kept] "' + 'b'.repeat(117) +
    '😀… tool_result [kept] ok ' + 'c'.repeat(198) + '😀…');
});

test('the final history cut preserves whole emoji and marks a partial tool interaction', async () => {
  const partial = ' [partial tool interaction]';
  const prefix = MARKER + '\nassistant: tool_result [';
  const id = 'x'.repeat(120_000 - prefix.length - partial.length - 2);
  const history = await projectedHistory([{ kind: 'tool_result', toolUseId: id + '😀tail', content: 'Done', isError: false }]);
  assert.equal(history, prefix + id + '…' + partial);
  assert.equal(history.length, 119_999);
});

test('history beyond the row or character budget starts with an omission marker and stays bounded', async () => {
  const rows: ChatMessage[] = Array.from({ length: 300 }, (_, index) => ({
    id: 'row-' + index, role: 'assistant', content: 'x'.repeat(800), agentId: 'claude', runStatus: 'succeeded',
  }));
  const { history } = fakeHistory({ recent: async () => rows });
  let captured: Turn | undefined;
  const provider = fakeProvider(async ({ turn, emit }) => { captured = turn; emit({ kind: 'text', text: 'ok' }); return {}; });
  const service = serviceWith({ history, provider });
  await service.start({ message: 'Next', provider: 'local' });
  const turn = await until(() => captured);
  assert.ok(turn.history.startsWith(MARKER), turn.history.slice(0, 80));
  assert.ok(turn.history.length <= 120_000, String(turn.history.length));
});

test('the page snapshot reaches the turn while the saved message and title stay plain', async () => {
  const page = { route: '/fonts', selectedIds: [] };
  const renamed: unknown[] = [];
  const { history, saved } = fakeHistory({ get: async () => ({ ...conversation, title: null }),
    rename: async input => { renamed.push(input.title); return conversation; } });
  let captured: Turn | undefined;
  const provider = fakeProvider(async ({ turn, emit }) => { captured = turn; emit({ kind: 'text', text: 'ok' }); return {}; });
  await serviceWith({ history, provider }).start({ message: 'Bigger', provider: 'local', page });
  const turn = await until(() => captured);
  assert.deepEqual(turn.page, page);
  assert.equal(turn.message, 'Bigger');
  assert.equal(saved.find(row => row.role === 'user')?.content, 'Bigger');
  assert.deepEqual(renamed, ['Bigger']);
});

/** Runs one resumed turn whose first attempt fails, and records each attempt's session and every session write. */
async function resumedTurn(error: Error, activity: ChatEvent[] = []) {
  const writes: Array<string | undefined> = [];
  const attempts: Array<string | undefined> = [];
  const { history, saved } = fakeHistory({ session: async () => 'saved-session', setSession: async input => { writes.push(input.session); } });
  const provider = fakeProvider(async ({ turn, emit }) => {
    attempts.push(turn.session);
    if (attempts.length === 1) {
      activity.forEach(emit);
      throw error;
    }
    emit({ kind: 'text', text: 'Fresh reply' });
    return { session: 'new-session' };
  });
  await serviceWith({ history, provider }).start({ message: 'Next', provider: 'claude' });
  const reply = await until(() => saved.find(row => row.runStatus === 'failed' || row.runStatus === 'succeeded'));
  return { attempts, writes, status: reply.runStatus };
}

test('a temporary failure keeps the saved CLI session and is not replayed', async () => {
  for (const error of [new Refusal('unavailable', 'The CLI reported an authentication problem. Sign in and try again.'), new Error('worker crashed')]) {
    assert.deepEqual(await resumedTurn(error), { attempts: ['saved-session'], writes: [], status: 'failed' });
  }
});

test('a lost CLI session is dropped and the untouched message starts a new one', async () => {
  assert.deepEqual(await resumedTurn(new SessionLost('The CLI exited with code 1.')),
    { attempts: ['saved-session', undefined], writes: [undefined, 'new-session'], status: 'succeeded' });
});

test('a lost CLI session with observed activity is dropped without a replay', async () => {
  assert.deepEqual(await resumedTurn(new SessionLost('The CLI exited with code 1.'), [{ kind: 'text', text: 'Partial' }]),
    { attempts: ['saved-session'], writes: [undefined], status: 'failed' });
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

test('closing does not wait for a provider check that is still running, and starts no new one', async () => {
  let checks = 0;
  const provider: ChatProvider = { ...fakeProvider(async () => ({})), inventory: () => { checks += 1; return new Promise(() => {}); } };
  const service = serviceWith({ history: fakeHistory().history, provider });
  const running = assert.rejects(service.inventory({ refresh: false }), /Studio is closing/);
  await service.close();
  await running;
  await assert.rejects(service.inventory({ refresh: false }), /Studio is closing/);
  assert.equal(checks, 1);
});

test('the saved selection is the CLI checked first', async () => {
  const asked: (string | undefined)[] = [];
  const provider: ChatProvider = { ...fakeProvider(async () => ({})), inventory: async ({ first }) => { asked.push(first); return []; } };
  const selection: ChatSelection = { read: async () => 'codex', save: async () => {} };
  const service = serviceWith({ history: fakeHistory().history, provider, selection });
  await service.inventory({ refresh: false });
  await service.select('opencode');
  await service.inventory({ refresh: true });
  assert.deepEqual(asked, ['codex', 'opencode']);
});

test('a finished reply can still be read after the next send has started', async () => {
  const { history, saved } = fakeHistory();
  const provider = fakeProvider(async ({ emit }) => { emit({ kind: 'text', text: 'ok' }); return {}; });
  const service = serviceWith({ history, provider });
  const first = await service.start({ message: 'First', provider: 'local' });
  await until(() => saved.find(row => row.runStatus === 'succeeded'));
  await new Promise(resolve => setImmediate(resolve));
  await service.start({ message: 'Second', provider: 'local' });
  const frames: string[] = [];
  service.run(first.id)?.attach(frame => frames.push(frame.kind));
  assert.deepEqual(frames, ['text', 'end']);
  await service.close();
});

test('each conversation replies on its own: stop, approvals token, attachments, deletion and close act on one', async () => {
  const rows = new Map(['one', 'two'].map(name => [name, { ...conversation, id: name }]));
  const { history, saved } = fakeHistory({ get: async id => rows.get(id) ?? null });
  const turns = new Map<string, Turn>();
  const provider = fakeProvider(async ({ turn, signal, emit }) => {
    turns.set(turn.conversationId!, turn);
    signal.throwIfAborted();
    emit({ kind: 'text', text: 'Started.' });
    await new Promise<void>(resolve => {
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
    signal.throwIfAborted();
    return {};
  });
  let released = 0;
  let next = 0;
  const service = createChat({ history, provider, report: () => 'ERR', id: () => 'id-' + (next += 1), token: () => 'token-' + (next += 1), now: () => 1_000,
    redactReply: token => createStreamingRedactor({ vendorKeys: true, exactSecrets: [token], marker: '[redacted]' }),
    attachments: {
      claim: async ({ attachments, runId }) => attachments.map(file => ({ id: file.path, name: file.name, kind: 'file' as const, size: 1, path: '/tmp/' + runId })),
      release: async () => { released += 1; },
    } });
  const attached = (path: string) => [{ path, name: 'a.txt', kind: 'file' as const }];
  const one = await service.start({ conversationId: 'one', message: 'One', provider: 'local', attachments: attached('first') });
  const two = await service.start({ conversationId: 'two', message: 'Two', provider: 'local', attachments: attached('second') });
  await until(() => turns.size === 2 ? true : undefined);
  await assert.rejects(service.start({ conversationId: 'one', message: 'Again', provider: 'local' }), /Finish the active reply/);
  await assert.rejects(service.delete('two'), /Finish the active reply/);
  assert.equal(service.authorized(turns.get('one')!.token)?.id, one.id);
  assert.equal(service.authorized(turns.get('two')!.token)?.id, two.id);
  assert.notEqual(service.attachment('first').path, service.attachment('second').path);

  service.run(one.id)!.stop();
  await until(() => saved.find(row => row.runStatus === 'canceled'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(service.run(two.id)!.signal.aborted, false, 'Stopping one reply leaves the other running.');
  assert.equal(service.authorized(turns.get('one')!.token), undefined);
  assert.ok(service.authorized(turns.get('two')!.token));
  assert.throws(() => service.attachment('first'), /no longer available/);
  assert.equal(service.attachment('second').name, 'a.txt');
  assert.equal(released, 1);
  await service.delete('one');

  await service.start({ conversationId: 'one', message: 'Three', provider: 'local' });
  await service.close();
  assert.equal(released, 2);
  assert.equal(saved.filter(row => row.runStatus === 'canceled').length, 3, 'Closing stops every reply.');
});

test('an id that was never attached points at the tools for staged uploads while the reply runs', async () => {
  const { history, saved } = fakeHistory();
  const asked: string[] = [];
  const ask = () => {
    try { service.attachment('attachment:00000000-0000-4000-8000-000000000000'); }
    catch (error) { asked.push(error instanceof Refusal ? error.message : String(error)); }
  };
  const provider = fakeProvider(async ({ emit }) => { ask(); emit({ kind: 'text', text: 'ok' }); return {}; });
  const service = serviceWith({ history, provider });
  await service.start({ message: 'Use my upload', provider: 'local' });
  await until(() => saved.find(row => row.runStatus === 'succeeded'));
  await service.close();
  ask();
  assert.match(asked[0]!, /no attached file with this id/);
  assert.match(asked[0]!, /asset\.import/);
  assert.match(asked[0]!, /fonts\.install/);
  assert.equal(asked[1], 'This attachment is no longer available. Attach it again.');
});

test('a client that leaves during history lookup never starts the provider', async () => {
  const client = new AbortController();
  const { history, saved } = fakeHistory({ recent: async () => { client.abort(); return []; } });
  let calls = 0;
  const provider = fakeProvider(async () => { calls += 1; return {}; });
  const service = serviceWith({ history, provider });
  await service.start({ message: 'Hello', provider: 'local' }, client.signal);
  await until(() => saved.find(row => row.runStatus === 'canceled'));
  assert.equal(calls, 0);
});

test('a vendor key split across reply events reaches neither listeners nor saved history', async () => {
  const { history, saved } = fakeHistory();
  const key = 'sk-ant-api03-' + 'a1B2c3D4'.repeat(6);
  const provider = fakeProvider(async ({ emit }) => {
    emit({ kind: 'text', text: 'Use ' + key.slice(0, 20) });
    emit({ kind: 'text', text: key.slice(20) + ' for this service.' });
    return {};
  });
  const service = serviceWith({ history, provider });
  const reply = await service.start({ message: 'Hello', provider: 'local' });
  const chunks: string[] = [];
  service.run(reply.id)?.attach(frame => { if (frame.kind === 'text') chunks.push(frame.text); });
  const stored = await until(() => saved.find(row => row.runStatus === 'succeeded'));
  assert.equal(chunks.join(''), 'Use [REDACTED:anthropic_key] for this service.');
  assert.equal(stored.content, chunks.join(''));
  assert.ok(!JSON.stringify(stored).includes(key));
});


test('buffered reply text stays within the event limit without cutting a surrogate pair', async () => {
  const { history, saved } = fakeHistory();
  const suffix = 'word '.repeat(4799) + 'end😀';
  const provider = fakeProvider(async ({ emit }) => {
    emit({ kind: 'text', text: 'y' });
    emit({ kind: 'text', text: suffix });
    return {};
  });
  await serviceWith({ history, provider }).start({ message: 'Hello', provider: 'local' });
  const stored = await until(() => saved.find(row => row.runStatus === 'succeeded'));
  const frames = (stored.events ?? []).map(event => chatEvent.parse(event));
  assert.equal(stored.content, 'y' + suffix);
  assert.ok(frames.length > 1);
  for (const event of frames) if (event.kind === 'text') assert.doesNotMatch(event.text, /[\uD800-\uDFFF]/u);
});

for (const cut of ['stop', 'expire'] as const) {
  for (const costUsd of [undefined, 0.25]) test(cut + ' keeps last usage and explains missing cost ' + costUsd, async () => {
    const prior = { kind: 'usage', costSessionId: 'session', cumulativeCostUsd: 1 } as const;
    const { history, saved } = fakeHistory({ recent: async () => [
      { id: 'previous', role: 'assistant', agentId: 'claude', createdAt: 1, content: 'Done', events: [prior] },
    ] });
    let seen: Turn | undefined;
    const provider = fakeProvider(async ({ turn, signal, emit }) => {
      seen = turn;
      emit({ kind: 'text', text: 'Partial' });
      if (costUsd !== undefined) emit({ kind: 'usage', inputTokens: 8 });
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      if (costUsd !== undefined) emit({ kind: 'usage', costUsd, outputTokens: 3 });
      emit({ kind: 'text', text: 'Late' });
      signal.throwIfAborted();
      return {};
    });
    const service = serviceWith({ history, provider });
    const { id } = await service.start({ message: 'Next', provider: 'claude' });
    const turn = await until(() => seen);
    service.run(id)![cut]();
    const row = await until(() => saved.find(message => message.runStatus === (cut === 'stop' ? 'canceled' : 'failed')));
    assert.doesNotMatch(row.content, /Late/);
    if (costUsd === undefined) assert.match(row.content, /cost is unknown/i);
    else {
      assert.doesNotMatch(row.content, /cost is unknown/i);
      assert.deepEqual(row.events?.filter(event => event.kind === 'usage'), [
        { kind: 'usage', inputTokens: 8 }, { kind: 'usage', costUsd, outputTokens: 3 },
      ]);
    }
    assert.deepEqual(turn.priorUsage, [prior]);
  });
}

test('stopping one millisecond before the deadline keeps partial text as cancelled', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { history, saved } = fakeHistory();
  let begin!: () => void;
  const started = new Promise<void>(resolve => { begin = resolve; });
  const provider = fakeProvider(async ({ signal, emit }) => {
    emit({ kind: 'text', text: 'Opening paragraph' });
    begin();
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    signal.throwIfAborted();
    return {};
  });
  const service = serviceWith({ history, provider });
  const run = await service.start({ message: 'Hello', provider: 'local' });
  await started;
  context.mock.timers.tick(15 * 60_000 - 1);
  service.run(run.id)!.stop();
  context.mock.timers.tick(1);
  context.mock.timers.reset();
  const row = await until(() => saved.find(message => message.runStatus === 'canceled'));
  assert.match(row.content, /Opening paragraph/);
  assert.doesNotMatch(row.content, /The reply stopped/);
  assert.deepEqual(saved.filter(message => message.role === 'assistant').map(message => [message.id, message.runStatus]),
    [[row.id, 'running'], [row.id, 'canceled']]);
});

test('the injected deadline expires a partial reply and releases the timer', async () => {
  const { history, saved } = fakeHistory();
  let expire!: () => void;
  const scheduled: number[] = [];
  let released = 0;
  const provider = fakeProvider(async ({ emit, signal }) => {
    emit({ kind: 'text', text: 'First line' });
    expire();
    signal.throwIfAborted();
    return {};
  });
  const service = serviceWith({ history, provider, deadline(callback, ms) {
    scheduled.push(ms);
    expire = callback;
    return () => { released++; };
  } });
  await service.start({ message: 'Hello', provider: 'local' });
  const row = await until(() => saved.find(message => message.runStatus === 'failed'));
  assert.deepEqual(scheduled, [900_000, 900_000]);
  assert.match(row.content, /First line\s+The reply stopped after 15 minutes with no activity/);
  assert.equal(released, 2);
});

for (const activity of ['output', 'job'] as const) test(activity + ' extends the idle window but silence still expires', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { history } = fakeHistory();
  let begin!: (emit: (event: ChatEvent) => void) => void;
  const ready = new Promise<(event: ChatEvent) => void>(resolve => { begin = resolve; });
  const provider = fakeProvider(async ({ emit, signal }) => {
    begin(emit);
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    return {};
  });
  const service = serviceWith({ history, provider });
  const { id } = await service.start({ message: 'Hello', provider: 'local' });
  const emit = await ready;
  const run = service.run(id)!;
  context.mock.timers.tick(899_999);
  if (activity === 'output') emit({ kind: 'text', text: 'More' });
  else run.pendingJobs.running = 1;
  context.mock.timers.tick(1);
  assert.equal(run.signal.aborted, false);
  run.pendingJobs.running = 0;
  context.mock.timers.tick(900_000);
  assert.equal(run.signal.aborted, true);
});

test('a reply that never goes quiet still stops at the 24-hour limit, and says so', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const { history, saved } = fakeHistory();
  let begin!: () => void;
  const started = new Promise<void>(resolve => { begin = resolve; });
  const provider = fakeProvider(async ({ signal }) => {
    begin();
    await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
    signal.throwIfAborted();
    return {};
  });
  const service = serviceWith({ history, provider });
  const { id } = await service.start({ message: 'Hello', provider: 'local' });
  await started;
  service.run(id)!.pendingJobs.running = 1;
  // One step per quiet window, so each check runs and renews before the next.
  for (let window = 0; window < 24 * 4; window++) context.mock.timers.tick(15 * 60_000);
  context.mock.timers.reset();
  const failed = await until(() => saved.find(row => row.runStatus === 'failed'));
  assert.match(failed.content, /The reply stopped at the 24-hour limit/);
});
