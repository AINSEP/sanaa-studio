import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiTraceEvent, AiTraceSink } from '@jini-ai/core/contracts/ai-trace';
import { traceTurn } from '../src/trace.js';

function fakeSink() {
  const records: AiTraceEvent[] = [];
  const sink: AiTraceSink = { record: event => { records.push(event); } };
  return { sink, records };
}

test('without a sink both methods are no-ops', () => {
  const trace = traceTurn({ runId: 'run', provider: 'claude', input: 'hello', secrets: [] });
  assert.equal(trace.observe({ type: 'text_delta', delta: 'x' }), undefined);
  assert.equal(trace.finish('succeeded'), undefined);
});

test('records the run start, finishes once, and redacts the token from captured input', () => {
  const { sink, records } = fakeSink();
  const token = 'sanaa-secret-token';
  const trace = traceTurn({ sink, runId: 'run-1', provider: 'claude', input: 'use ' + token, secrets: [token] });
  assert.equal(records.length, 0);
  trace.start('sonnet');
  assert.equal(records[0]?.kind, 'run_started');
  trace.finish('succeeded');
  trace.finish('failed');
  assert.equal(records.filter(event => event.kind === 'run_finished').length, 1);
  assert.equal(JSON.stringify(records).includes(token), false);
});

test('carries the server trace id on every recorded event', () => {
  const { sink, records } = fakeSink();
  const trace = traceTurn({ sink, runId: 'run-1', provider: 'claude', input: 'hello', secrets: [], traceId: 'abc' });
  trace.start('gpt-6.2-sol');
  trace.observe({ type: 'text_delta', delta: 'hi' });
  trace.finish('succeeded');
  assert.ok(records.length > 0);
  assert.equal(records.every(event => event.traceId === 'abc'), true);
});

test('an opencode turn records the SubQ model it launched', () => {
  const { sink, records } = fakeSink();
  const trace = traceTurn({ sink, runId: 'run-1', provider: 'opencode', input: 'hello', secrets: [] });
  trace.start('subq/subq-savant-1.4');
  trace.finish('succeeded');
  assert.match(JSON.stringify(records), /subq\/subq-savant-1\.4/);
});

test('records the launched model, and a turn that fails before launch as unresolved', () => {
  const launched = fakeSink();
  const ran = traceTurn({ sink: launched.sink, runId: 'run-1', provider: 'codex', input: 'hello', secrets: [] });
  ran.start('gpt-6.2-sol');
  ran.start('other');
  ran.finish('succeeded');
  assert.match(JSON.stringify(launched.records), /gpt-6\.2-sol/);
  assert.doesNotMatch(JSON.stringify(launched.records), /"other"/);
  const early = fakeSink();
  traceTurn({ sink: early.sink, runId: 'run-2', provider: 'codex', input: 'hello', secrets: [] }).finish('failed');
  assert.match(JSON.stringify(early.records), /unresolved/);
});
