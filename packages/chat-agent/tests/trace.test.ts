import assert from 'node:assert/strict';
import test from 'node:test';
import type { AiTraceEvent, AiTraceSink } from '@jini-ai/core/contracts/ai-trace';
import { deferred } from '../../../development/test-support/deferred.js';
import { traceTurn } from '../src/trace.js';
import { createWorkerTrace } from '../src/worker-trace.js';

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

test('a later worker turn recovers tracing after a transient open failure', async t => {
  const failure = new Error('SQLite was temporarily busy');
  const lease = { aiTrace: fakeSink().sink, close: t.mock.fn(async () => {}) };
  const open = t.mock.fn(async () => lease);
  open.mock.mockImplementationOnce(async () => { throw failure; });
  const report = t.mock.fn((_error: unknown) => {});
  const trace = createWorkerTrace(open, report);

  assert.equal(await trace.get(), undefined);
  assert.equal(open.mock.callCount(), 1);
  assert.deepEqual(report.mock.calls.map(call => call.arguments), [[failure]]);
  assert.equal(await trace.get(), lease);
  assert.equal(await trace.get(), lease);
  assert.equal(open.mock.callCount(), 2);
  await trace.close();
  assert.equal(lease.close.mock.callCount(), 1);
});

test('concurrent trace callers share initialization and shutdown releases one lease', async t => {
  const lease = { aiTrace: fakeSink().sink, close: t.mock.fn(async () => {}) };
  const startup = deferred<typeof lease>();
  const open = t.mock.fn(() => startup.promise);
  const report = t.mock.fn();
  const trace = createWorkerTrace(open, report);

  const first = trace.get();
  const second = trace.get();
  assert.equal(second, first);
  const closing = trace.close();
  assert.equal(trace.close(), closing);
  assert.equal(trace.get(), undefined);
  assert.equal(lease.close.mock.callCount(), 0);

  startup.resolve(lease);
  assert.deepEqual(await Promise.all([first, second]), [lease, lease]);
  await closing;
  assert.equal(open.mock.callCount(), 1);
  assert.equal(lease.close.mock.callCount(), 1);
  assert.equal(report.mock.callCount(), 0);
});

test('the worker stops opening traces after three failed attempts', async t => {
  const failure = new Error('Trace storage is unavailable');
  const open = t.mock.fn(async () => { throw failure; });
  const report = t.mock.fn((_error: unknown) => {});
  const trace = createWorkerTrace(open, report);

  for (let turn = 0; turn < 5; turn++) {
    assert.equal(await trace.get(), undefined);
  }
  await trace.close();
  assert.equal(open.mock.callCount(), 3);
  assert.deepEqual(report.mock.calls.map(call => call.arguments), [[failure], [failure], [failure]]);
});

test('an unpicked run starts with its provider and records the CLI model on the turn', () => {
  const { sink, records } = fakeSink();
  const trace = traceTurn({ sink, runId: 'run', provider: 'claude', input: 'hello', secrets: [] });
  trace.start('claude');
  trace.observe({ type: 'status', label: 'observed_model', model: 'fixture-reported' });
  trace.observe({ type: 'text_delta', delta: 'reply' });
  trace.finish('succeeded');
  assert.equal(records.find(event => event.kind === 'run_started')?.model, 'claude');
  assert.equal(records.find(event => event.kind === 'model_turn')?.model, 'fixture-reported');
});

test('the local run row gets the CLI charge on success and partial usage on cancellation', async context => {
  const { openLocalTrace } = await import('@sanaa/trace-sqlite');
  const { DatabaseSync } = await import('node:sqlite');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const directory = await mkdtemp(join(tmpdir(), 'studio-run-'));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'local.sqlite');
  const local = openLocalTrace({ path });
  assert.ok(local);
  try {
    for (const runId of ['direct', 'none', 'partial', 'resumed', 'tokens']) {
      const trace = traceTurn({ runId, provider: 'claude', input: 'private fixture prompt', secrets: [], sink: local.aiTrace,
        priorUsage: [{ kind: 'usage', costSessionId: 'session', cumulativeCostUsd: 1 }] });
      trace.start('fixture');
      if (runId === 'resumed') trace.observe({ type: 'usage', costSessionId: 'session', cumulativeCostUsd: 1.5 });
      if (runId === 'direct' || runId === 'partial') trace.observe({ type: 'usage', costUsd: 0.25, usage: { input_tokens: 8 } });
      if (runId === 'tokens') trace.observe({ type: 'usage', usage: { output_tokens: 3 } });
      trace.finish(runId === 'direct' || runId === 'resumed' ? 'succeeded' : 'cancelled');
    }
  } finally { await local.close(); }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    for (const table of ['runs', 'turns']) {
      const inputs = db.prepare('SELECT input_text FROM ' + table).all();
      assert.ok(inputs.length > 0);
      assert.doesNotMatch(JSON.stringify(inputs), /private fixture prompt/);
    }
    const rows = db.prepare('SELECT run_id, cost_usd, input_tokens, output_tokens FROM runs ORDER BY run_id').all();
    assert.deepEqual(rows.map(row => Object.values(row)), [
      ['direct', 0.25, 8, null], ['none', null, null, null], ['partial', 0.25, 8, null],
      ['resumed', 0.5, null, null], ['tokens', null, null, 3],
    ]);
  } finally { db.close(); }
});

test('the trace names delegated Studio calls without promoting arbitrary input', () => {
  const { sink, records } = fakeSink();
  const trace = traceTurn({ sink, runId: 'fixture', provider: 'codex', input: 'fixture', secrets: [] });
  trace.start('fixture');
  for (const [id, name, input] of [
    ['read', 'mcp__studio__execute_readonly_delegated_tool', { toolId: 'asset.list', input: {} }],
    ['write', 'execute_delegated_tool', JSON.stringify({ toolId: 'asset.save_generated', input: {} })],
    ['other', 'ordinary', { toolId: 'asset.list' }],
    ['invalid', 'execute_delegated_tool', { toolId: 'private text' }],
  ] as const) {
    trace.observe({ type: 'tool_use', id, name, input });
    trace.observe({ type: 'tool_result', toolUseId: id, content: 'fixture', isError: id === 'write' });
  }
  trace.finish('succeeded');
  assert.deepEqual(records.filter(event => event.kind === 'tool_call').map(event => [event.name, event.isError]), [
    ['asset.list', false], ['asset.save_generated', true], ['ordinary', false], ['execute_delegated_tool', false],
  ]);
});
