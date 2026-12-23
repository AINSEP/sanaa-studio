import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { settingsDefaults } from '@sanaa/contracts';
import { createApi } from '../src/shared/api.js';
import { useAgentBehavior } from '../src/shared/assistant-behavior.js';
import { runHook } from './run-hook.js';

test('closing the assistant stops the current reply only when the saved switch is on', async t => {
  const settings = { ...settingsDefaults };
  const session = { api: createApi(async () => Response.json({ ok: true, value: settings })),
    stamp: 0, invoke: async () => undefined };
  const stopRun = t.mock.fn();
  const composer = { current: { stopRun } };
  let exits = 0;
  const hook = runHook(() => useAgentBehavior({ session, exits, composer, visible: exits === 0, activeRun: () => 'run', t: key => key }));
  const leave = async () => { exits++; hook.rerender(); await hook.settle(); };
  t.after(() => hook.unmount());
  await hook.settle();
  await leave();
  assert.equal(stopRun.mock.callCount(), 0);
  settings.stopOnExit = true;
  session.stamp++;
  hook.rerender();
  await hook.settle();
  assert.equal(stopRun.mock.callCount(), 0, 'Turning the switch on does not stop a reply.');
  await leave();
  assert.equal(stopRun.mock.callCount(), 1);
});

test('a failed switch save clears busy, restores the saved value and shows a sentence on that switch', async t => {
  const save = deferred<unknown>();
  const session = {
    api: createApi(async () => Response.json({ ok: true, value: settingsDefaults })),
    stamp: 0, invoke: t.mock.fn(() => save.promise),
  };
  const hook = runHook(() => useAgentBehavior({ session, exits: 0, visible: true, activeRun: () => undefined, composer: { current: null }, t: key => key }));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.equal(hook.current.ports.alwaysOn?.on, true);
  hook.current.ports.alwaysOn?.onChange({ on: false });
  await hook.settle();
  assert.deepEqual(session.invoke.mock.calls.map(call => call.arguments), [['studio.settings.set', { alwaysOn: false }]]);
  assert.equal(hook.current.ports.alwaysOn?.on, false);
  assert.equal(hook.current.ports.alwaysOn?.busy, true);
  assert.equal(hook.current.ports.stopOnExit?.busy, false);
  save.resolve(undefined);
  await hook.settle();
  assert.equal(hook.current.ports.alwaysOn?.on, true);
  assert.equal(hook.current.ports.alwaysOn?.busy, false);
  assert.equal(hook.current.ports.alwaysOn?.error, 'Studio could not save this setting.');
  assert.equal(hook.current.ports.stopOnExit?.error, null);
});

for (const change of ['none', 'finished', 'new run', 'reopened'] as const) {
  test(`a close before settings load only stops the same run if still hidden (${change})`, async t => {
    const settings = deferred<Response>();
    const session = { api: createApi(() => settings.promise), stamp: 0, invoke: async () => undefined };
    const stopRun = t.mock.fn();
    const composer = { current: { stopRun } };
    let run: string | undefined = 'first';
    let visible = true;
    let exits = 0;
    const hook = runHook(() => useAgentBehavior({ session, exits, visible, activeRun: () => run, composer, t: key => key }));
    t.after(() => hook.unmount());
    visible = false;
    exits++;
    hook.rerender();
    await hook.settle();
    assert.equal(stopRun.mock.callCount(), 0);
    if (change === 'reopened') {
      visible = true;
      hook.rerender();
      await hook.settle();
    }
    if (change === 'finished') run = undefined;
    if (change === 'new run') run = 'second';
    settings.resolve(Response.json({ ok: true, value: { ...settingsDefaults, stopOnExit: true } }));
    await hook.settle();
    assert.equal(stopRun.mock.callCount(), change === 'none' ? 1 : 0);
  });
}
