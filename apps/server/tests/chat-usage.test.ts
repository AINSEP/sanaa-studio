import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeEvents } from '../../../packages/chat-agent/src/native-events.js';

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
