import assert from 'node:assert/strict';
import test from 'node:test';
import { SessionLost, type ChatEvent } from '@sanaa/contracts';
import { cliSessionLost, createNativeEvents } from '../src/native-events.js';

function collect(provider: 'claude' | 'opencode' = 'claude') {
  const events: ChatEvent[] = [];
  return { events, native: createNativeEvents({ emit: event => events.push(event), token: 'secret', provider }) };
}

test('native calls show their names even without inputs or IDs and never echo arguments', () => {
  const { events, native } = collect();
  native.observe({ type: 'tool_use', name: 'Bash' });
  native.observe({ type: 'tool_use', name: 'Read', id: 'read-1', input: { path: 'private' } });
  native.observe({ type: 'tool_result', toolUseId: 'read-1', content: 'private' });
  const first = events[0];
  assert.ok(first?.kind === 'tool_use' && first.id);
  assert.deepEqual(events, [
    { kind: 'tool_use', id: first.id, name: 'Bash', input: null },
    { kind: 'tool_use', id: 'read-1', name: 'Read', input: null },
    { kind: 'tool_result', toolUseId: 'read-1', content: 'Studio does not keep what this call answered.', isError: false },
  ]);
});

test('a native call that failed says that its error text is not kept, and shows none of it', () => {
  const { events, native } = collect();
  native.observe({ type: 'tool_use', name: 'Bash', id: 'run-1', input: { command: 'private' } });
  native.observe({ type: 'tool_result', toolUseId: 'run-1', content: 'private: exit 2', isError: true });
  assert.deepEqual(events.at(-1), { kind: 'tool_result', toolUseId: 'run-1', isError: true,
    content: 'This call failed. Studio does not keep its error text.' });
  assert.doesNotMatch(JSON.stringify(events), /private|exit 2/);
});

test('the daemon model receipts become model events on the turn', () => {
  const { events, native } = collect();
  native.observe({ type: 'status', label: 'starting_model', model: 'subq/subq-savant-1.4' });
  native.observe({ type: 'status', label: 'model_switch', model: 'subq/subq-savant-1.5', previousModel: 'subq/subq-savant-1.4' });
  native.observe({ type: 'status', label: 'thinking' });
  assert.deepEqual(events, [
    { kind: 'ext', name: 'model', data: { model: 'subq/subq-savant-1.4' } },
    { kind: 'ext', name: 'model', data: { model: 'subq/subq-savant-1.5' } },
  ]);
});

test('opencode drops its native jini_ tool rows the way mcp__jini__ rows are dropped', () => {
  const opencode = collect('opencode');
  opencode.native.observe({ type: 'tool_use', id: 'tool-1', name: 'jini_get_page_context' });
  assert.deepEqual(opencode.events, []);
  const claude = collect('claude');
  claude.native.observe({ type: 'tool_use', id: 'tool-2', name: 'jini_get_page_context' });
  assert.deepEqual(claude.events, [{ kind: 'tool_use', id: 'tool-2', name: 'jini_get_page_context', input: null }]);
});

test('a successful Studio tool call without assistant text gets a neutral completion', () => {
  const { events, native } = collect('opencode');
  native.observe({ type: 'tool_use', id: 'tool-1', name: 'jini_get_page_context' });
  native.observe({ type: 'tool_result', toolUseId: 'tool-1', isError: false });
  native.finish({ state: 'succeeded', code: 0 });
  assert.deepEqual(events, [{ kind: 'text', text: 'Done — no summary was written.' }]);
});

test('usage and whitespace alone do not make a reply', () => {
  const { native } = collect();
  native.observe({ type: 'usage', usage: { input_tokens: 42 } });
  native.observe({ type: 'text_delta', delta: '  ' });
  assert.throws(() => native.finish({ state: 'succeeded', code: 0 }), { message: 'The CLI finished without a reply.' });
});

test('a nonzero CLI exit stays a failure after tool activity', () => {
  const { native } = collect();
  native.observe({ type: 'tool_result', toolUseId: 'tool-1' });
  assert.throws(() => native.finish({ state: 'failed', code: 2 }), { message: 'The CLI exited with code 2.' });
});

test('only a CLI that names a missing session reports it as lost', () => {
  for (const text of ['No conversation found with session ID: a13b9415-dcb9-4d76-a87b-6e318e9cde73',
    'no rollout found for thread id a13b9415-dcb9-4d76-a87b-6e318e9cde73',
    'Codex app-server refused thread/resume.', 'Error: Session not found']) assert.ok(cliSessionLost(text), text);
  for (const text of ['HTTP 401 Unauthorized', 'connect ECONNRESET', 'spawn claude ENOENT', '429 Too Many Requests',
    'The pinned model is not available for this CLI.']) assert.equal(cliSessionLost(text), false, text);
});

test('a lost session is reported only when the turn did nothing', () => {
  const lost = { state: 'failed', code: 1, sessionLost: true };
  assert.throws(() => collect().native.finish(lost), error => error instanceof SessionLost && error.message === 'The CLI exited with code 1.');
  assert.throws(() => collect().native.finish({ state: 'failed', code: 1 }), error => !(error instanceof SessionLost));
  const { native } = collect();
  native.observe({ type: 'text_delta', delta: 'Partial reply' });
  assert.throws(() => native.finish(lost), error => !(error instanceof SessionLost));
});

test('an output-limited reply settles successfully and keeps the text it received', () => {
  const { events, native } = collect();
  native.observe({ type: 'text_delta', delta: 'Partial reply' });
  native.finish({ state: 'succeeded', reason: 'output_limit', code: 0 });
  assert.deepEqual(events, [
    { kind: 'text', text: 'Partial reply' },
    { kind: 'status', code: 'output_limit', label: 'The CLI reached its output limit.' },
  ]);
  assert.doesNotThrow(() => collect().native.finish({ state: 'succeeded', reason: 'output_limit', code: 0 }));
});

test('an empty reply reports a known finish limit', () => {
  const { native } = collect();
  native.observe({ type: 'usage', stopReason: 'max_tool_turns' });
  assert.throws(() => native.finish({ state: 'succeeded', code: 0 }), { message: 'The CLI reached its tool step limit.' });
});

test('redacting a full text frame preserves the trailing text and its surrogate pair', () => {
  const { events, native } = collect();
  const prefix = 'a'.repeat(23_989);
  native.observe({ type: 'text_delta', delta: prefix + 'secret😀end' });
  assert.deepEqual(events, [
    { kind: 'text', text: prefix + '[redacted]' },
    { kind: 'text', text: '😀end' },
  ]);
});

test('a credential split across text deltas is redacted', () => {
  const { events, native } = collect();
  native.observe({ type: 'text_delta', delta: 'key: sec' });
  native.observe({ type: 'text_delta', delta: 'ret done' });
  native.finish({ state: 'succeeded', code: 0 });
  assert.equal(events.map(event => event.kind === 'text' ? event.text : '').join(''), 'key: [redacted] done');
});

test('one reply chunk over the event limit is split with no text lost and no surrogate pair cut', () => {
  const { events, native } = collect();
  const reply = 'a'.repeat(23_999) + '\u{1F600}' + 'b'.repeat(30_000);
  native.observe({ type: 'text_delta', delta: reply });
  native.finish({ state: 'succeeded', code: 0 });
  const chunks = events.map(event => event.kind === 'text' ? event.text : '');
  assert.equal(chunks.join(''), reply);
  assert.ok(chunks.every(chunk => chunk.length <= 24_000 && !/\p{Surrogate}/u.test(chunk)));
});

test('usage keeps the cost and time the CLI reported and makes none up', () => {
  const { events, native } = collect();
  const usage = { input_tokens: 4, output_tokens: 2 };
  const reported = { costUsd: 0.02, cumulativeCostUsd: 0.5, costSessionId: 'session-1', durationMs: 1200 };
  native.observe({ type: 'usage', usage, ...reported });
  native.observe({ type: 'usage', usage });
  native.observe({ type: 'usage', usage: null, costUsd: null, cumulativeCostUsd: -1, durationMs: Infinity, costSessionId: '' });
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [
    { kind: 'usage', inputTokens: 4, outputTokens: 2, ...reported },
    { kind: 'usage', inputTokens: 4, outputTokens: 2 },
    { kind: 'usage' },
  ]);
});

test('Codex usage keeps the last call input and the mark for totals that count earlier replies', () => {
  const { events, native } = collect();
  native.observe({ type: 'usage', usage: { input_tokens: 90, output_tokens: 8 }, lastCallInputTokens: 40, includesEarlierTurns: true });
  native.observe({ type: 'usage', usage: { input_tokens: 5 }, lastCallInputTokens: -1, includesEarlierTurns: 'yes' });
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [
    { kind: 'usage', inputTokens: 90, outputTokens: 8, lastCallInputTokens: 40, includesEarlierTurns: true },
    { kind: 'usage', inputTokens: 5 },
  ]);
});

test('native usage retains token counts and the step cap without forwarding arbitrary CLI metadata', () => {
  const events: unknown[] = [];
  const native = createNativeEvents({ emit: event => events.push(event), token: 'private', provider: 'claude' });
  native.observe({ type: 'usage', usage: { input_tokens: 12, output_tokens: 4 }, stopReason: 'max_tool_turns', sessionId: 'private', model: 'private' });
  native.observe({ type: 'usage', usage: { input_tokens: 7 }, stopReason: 'private' });
  assert.deepEqual(JSON.parse(JSON.stringify(events)), [
    { kind: 'usage', inputTokens: 12, outputTokens: 4, stopReason: 'max_tool_turns' },
    { kind: 'usage', inputTokens: 7 },
  ]);
  assert.equal(native.hasText(), false);
});

test('model, tool and usage strings redact the exact token without losing tool correlation', () => {
  const { events, native } = collect();
  native.observe({ type: 'status', label: 'observed_model', model: 'model-secret' });
  native.observe({ type: 'tool_use', name: 'tool-secret', id: 'call-secret' });
  native.observe({ type: 'tool_result', toolUseId: 'call-secret' });
  native.observe({ type: 'usage', costSessionId: 'session-secret' });
  assert.deepEqual(events.map(event => event.kind), ['ext', 'tool_use', 'tool_result', 'usage']);
  assert.doesNotMatch(JSON.stringify(events), /secret/);
  assert.equal(events[1]?.kind === 'tool_use' && events[1].id, events[2]?.kind === 'tool_result' && events[2].toolUseId);
});

test('a run’s delete card error code shows the delete card notice, unless the reply was cancelled', () => {
  const message = 'This CLI cannot show the delete approval card. Update the CLI and try again.';
  for (const exit of [{ state: 'failed', code: 0 }, { state: 'failed', code: null, signal: 'SIGTERM' }]) {
    const { native } = collect('opencode');
    native.failed('DELETE_APPROVAL_UNAVAILABLE');
    assert.throws(() => native.finish(exit), { message });
  }
  const cancelled = collect('opencode').native;
  cancelled.failed('DELETE_APPROVAL_UNAVAILABLE');
  assert.throws(() => cancelled.finish({ state: 'cancelled' }), { message: 'The CLI reply was cancelled.' });
  const other = collect('opencode').native;
  other.failed('AGENT_EXECUTION_FAILED');
  assert.throws(() => other.finish({ state: 'failed', code: 2 }), { message: 'The CLI exited with code 2.' });
});
