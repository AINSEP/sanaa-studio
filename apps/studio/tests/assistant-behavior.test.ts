import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { createElement } from 'react';
import { createSlotStore, PageSlotsProvider, useRightColumn } from '../src/shell/page-slots.js';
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
  const store = createSlotStore();
  const hook = runHook(() => useAgentBehavior({ session, composer, visible: false, activeRun: () => 'run', t: key => key }),
    probe => createElement(PageSlotsProvider, { store, children: probe }));
  const leave = async () => { store.set(state => ({ chatExits: state.chatExits + 1 })); await hook.settle(); };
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
  const hook = runHook(() => useAgentBehavior({ session, visible: true, activeRun: () => undefined, composer: { current: null }, t: key => key }));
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

test('Agent permissions saves the main switch, one ability and personal settings, each on its own', async t => {
  let saved = { ...settingsDefaults };
  const invoke = t.mock.fn(async (_tool: string, patch: unknown) => {
    saved = { ...saved, ...patch as Partial<typeof saved> };
    return saved;
  });
  const session = { api: createApi(async () => Response.json({ ok: true, value: saved })), stamp: 0, invoke };
  const hook = runHook(() => useAgentBehavior({ session, visible: true, activeRun: () => undefined, composer: { current: null }, t: key => key }));
  t.after(() => hook.unmount());
  const port = () => hook.current.ports.permissions;
  const change = async (input: { key?: string; enabled: boolean }) => { port().onChange(input); await hook.settle(); };
  await hook.settle();
  assert.equal(port().enabled, true);
  assert.deepEqual(port().capabilities.map(row => [row.key, row.enabled]),
    ['shell', 'fileWrite', 'web', 'workflows', 'loginEnvironment'].map(key => [key, true]));
  assert.equal(hook.current.ports.multipleAgents?.on, true);
  hook.current.ports.multipleAgents?.onChange({ on: false });
  await hook.settle();
  assert.equal(hook.current.ports.multipleAgents?.on, false);
  hook.current.ports.historyCompaction?.onChange({ on: false });
  await hook.settle();
  assert.equal(hook.current.ports.historyCompaction?.on, false);
  await change({ key: 'web', enabled: false });
  await change({ enabled: false });
  assert.ok(port().capabilities.every(row => !row.enabled));
  await change({ key: 'shell', enabled: false });
  port().personalCliTools?.onChange({ enabled: false });
  await hook.settle();
  assert.deepEqual(invoke.mock.calls.map(call => call.arguments[1]), [
    { cliCapabilities: { ...settingsDefaults.cliCapabilities, subagents: false } },
    { historyCompaction: false },
    { cliCapabilities: { ...settingsDefaults.cliCapabilities, subagents: false, web: false } },
    { fullCliAccess: false },
    { personalCliTools: false },
  ], 'An ability changed under an off main switch is not saved.');
  assert.equal(port().personalCliTools?.enabled, false);
});

for (const change of ['none', 'finished', 'new run', 'reopened'] as const) {
  test(`a close before settings load only stops the same run if still hidden (${change})`, async t => {
    const settings = deferred<Response>();
    const session = { api: createApi(() => settings.promise), stamp: 0, invoke: async () => undefined };
    const stopRun = t.mock.fn();
    const composer = { current: { stopRun } };
    let run: string | undefined = 'first';
    let visible = true;
    const store = createSlotStore();
    const hook = runHook(() => useAgentBehavior({ session, visible, activeRun: () => run, composer, t: key => key }),
      probe => createElement(PageSlotsProvider, { store, children: probe }));
    t.after(() => hook.unmount());
    visible = false;
    store.set(state => ({ chatExits: state.chatExits + 1 }));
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

test('a run that starts before React renders the close is still a different reply', async t => {
  const settings = deferred<Response>();
  const session = { api: createApi(() => settings.promise), stamp: 0, invoke: async () => undefined };
  const stopRun = t.mock.fn();
  const composer = { current: { stopRun } };
  const store = createSlotStore();
  let visible = true;
  let run = 'first';
  const hook = runHook(() => {
    const column = useRightColumn();
    useAgentBehavior({ session, visible, activeRun: () => run, composer, t: key => key });
    return column;
  }, probe => createElement(PageSlotsProvider, { store, children: probe }));
  t.after(() => hook.unmount());
  hook.current.show('ai');
  await hook.settle();
  hook.current.close(true);
  visible = false;
  run = 'second';
  hook.rerender();
  await hook.settle();
  settings.resolve(Response.json({ ok: true, value: { ...settingsDefaults, stopOnExit: true } }));
  await hook.settle();
  assert.equal(stopRun.mock.callCount(), 0);
});
