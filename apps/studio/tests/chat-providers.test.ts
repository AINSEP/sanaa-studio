import assert from 'node:assert/strict';
import test from 'node:test';
import type { StudioApi } from '../src/shared/api.js';
import { useChatInventory } from '../src/shared/chat-providers.js';
import { runHook } from './run-hook.js';

const failed = { ok: false, code: 'unavailable', message: 'No' };

function inventory(select: () => Promise<unknown>) {
  const api = { invoke: async (id: string) => id === 'chat.providers'
    ? { ok: true, value: { providers: [], selected: 'codex' } } : select() } as unknown as StudioApi;
  return runHook(() => useChatInventory(api, true));
}

for (const [name, select] of [['is refused', async () => failed], ['throws', async () => { throw new TypeError('Network reset'); }]] as const) {
  test('a CLI switch that ' + name + ' keeps the previous choice and says the switch failed', async () => {
    const hook = inventory(select);
    await hook.settle();
    hook.current.select({ agentId: 'claude' });
    await hook.settle();
    assert.deepEqual(hook.current.selection, { agentId: 'codex' });
    assert.equal(hook.current.failed, 'select');
    hook.unmount();
  });
}

test('an earlier refused switch does not undo a later one that saved', async () => {
  const replies = [failed, { ok: true, value: {} }];
  const hook = inventory(async () => replies.shift());
  await hook.settle();
  hook.current.select({ agentId: 'claude' });
  hook.current.select({ agentId: 'opencode' });
  await hook.settle();
  assert.deepEqual(hook.current.selection, { agentId: 'opencode' });
  assert.equal(hook.current.failed, false);
  hook.unmount();
});
