import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatEvent } from '@sanaa/contracts';
import { createNativeEvents } from '../src/native-events.js';

function collect(provider: 'claude' | 'opencode' = 'claude') {
  const events: ChatEvent[] = [];
  return { events, native: createNativeEvents({ emit: event => events.push(event), token: 'secret', provider }) };
}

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
