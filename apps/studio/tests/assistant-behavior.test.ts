import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsDefaults } from '@sanaa/contracts';
import { createApi } from '../src/shared/api.js';
import { useAgentBehavior } from '../src/shared/assistant-behavior.js';
import { runHook } from './run-hook.js';

test('closing the assistant stops the current reply only when the saved switch is on', async t => {
  const settings = { ...settingsDefaults };
  const session = { api: createApi(async () => Response.json({ ok: true, value: settings })),
    stamp: 0, invoke: async () => undefined };
  const close = t.mock.fn();
  const stopRun = t.mock.fn();
  const composer = { current: { stopRun } };
  const hook = runHook(() => useAgentBehavior({ session, close, composer }));
  t.after(() => hook.unmount());
  await hook.settle();
  hook.current.close();
  assert.equal(stopRun.mock.callCount(), 0);
  settings.stopOnExit = true;
  session.stamp++;
  hook.rerender();
  await hook.settle();
  assert.equal(stopRun.mock.callCount(), 0, 'Refreshing settings does not stop a reply.');
  hook.current.close();
  assert.equal(stopRun.mock.callCount(), 1);
  assert.equal(close.mock.callCount(), 2);
});
