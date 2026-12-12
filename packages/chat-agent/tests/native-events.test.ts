import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatEvent } from '@sanaa/contracts';
import { createNativeEvents } from '../src/native-events.js';

function collect(provider: 'claude' | 'opencode' = 'claude') {
  const events: ChatEvent[] = [];
  return { events, native: createNativeEvents({ emit: event => events.push(event), token: 'secret', provider }) };
}

test('starting_model and observed_model statuses become model events on the turn', () => {
  const { events, native } = collect();
  native.observe({ type: 'status', status: 'starting_model', model: 'subq/subq-savant-1.4' });
  native.observe({ type: 'status', status: 'observed_model', model: 'subq/subq-savant-1.4' });
  assert.deepEqual(events, [{ kind: 'model', model: 'subq/subq-savant-1.4' }, { kind: 'model', model: 'subq/subq-savant-1.4' }]);
});

test('opencode drops its native jini_ tool rows the way mcp__jini__ rows are dropped', () => {
  const opencode = collect('opencode');
  opencode.native.observe({ type: 'tool_use', id: 'tool-1', name: 'jini_get_page_context' });
  assert.deepEqual(opencode.events, []);
  const claude = collect('claude');
  claude.native.observe({ type: 'tool_use', id: 'tool-2', name: 'jini_get_page_context' });
  assert.deepEqual(claude.events, [{ kind: 'tool_use', id: 'tool-2', name: 'jini_get_page_context', input: null }]);
});
