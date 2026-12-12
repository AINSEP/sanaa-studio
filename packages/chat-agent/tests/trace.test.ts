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
  const trace = traceTurn({ runId: 'run', provider: 'claude', model: 'model', input: 'hello', secrets: [] });
  assert.equal(trace.observe({ type: 'text_delta', delta: 'x' }), undefined);
  assert.equal(trace.finish('succeeded'), undefined);
});

test('records the run start, finishes once, and redacts the token from captured input', () => {
  const { sink, records } = fakeSink();
  const token = 'sanaa-secret-token';
  const trace = traceTurn({ sink, runId: 'run-1', provider: 'claude', model: 'model', input: 'use ' + token, secrets: [token] });
  assert.equal(records[0]?.kind, 'run_started');
  trace.finish('succeeded');
  trace.finish('failed');
  assert.equal(records.filter(event => event.kind === 'run_finished').length, 1);
  assert.equal(JSON.stringify(records).includes(token), false);
});

test('carries the server trace id on every recorded event', () => {
  const { sink, records } = fakeSink();
  const trace = traceTurn({ sink, runId: 'run-1', provider: 'claude', model: 'model', input: 'hello', secrets: [], traceId: 'abc' });
  trace.observe({ type: 'text_delta', delta: 'hi' });
  trace.finish('succeeded');
  assert.ok(records.length > 0);
  assert.equal(records.every(event => event.traceId === 'abc'), true);
});
