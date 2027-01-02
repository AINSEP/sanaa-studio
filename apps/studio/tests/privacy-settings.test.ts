import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { settingsDefaults } from '@sanaa/contracts';
import { PrivacySettings, usePrivacySettings } from '../src/pages/PrivacySettings.js';
import { createApi } from '../src/shared/api.js';
import { useAgentBehavior } from '../src/shared/assistant-behavior.js';
import { runHook } from './run-hook.js';

const { fullCliAccess, cliCapabilities } = settingsDefaults;

const saved = { keepLocation: true, stripMetadata: true, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' as const };

test('the privacy page renders two independent toggles', () => {
  const html = renderToStaticMarkup(createElement(PrivacySettings, {
    model: { settings: saved, saving: false, failed: false, save: async () => undefined },
    useTHook: () => key => key,
  }));
  assert.match(html, /Remove location data from edited photos/);
  assert.match(html, /Strip private metadata from saved files/);
  assert.equal(html.match(/type="checkbox"/g)?.length, 2);
  assert.match(html, /<input(?=[^>]*data-agent-element="privacy-remove-location")(?=[^>]*aria-describedby="[^"]+")[^>]*>/);
  assert.match(html, /<input(?=[^>]*data-agent-element="privacy-strip-metadata")(?=[^>]*aria-describedby="[^"]+")[^>]*>/);
  assert.equal(html.match(/checked=""/g)?.length, 1);
});

test('metadata saves only its patch and a refusal or connection failure restores both fields', async t => {
  const patch = { stripMetadata: false };
  const calls: unknown[] = [];
  let stored = saved;
  let save = async (): Promise<unknown> => { stored = { ...stored, ...patch }; return stored; };
  const api = createApi(async () => Response.json({ ok: true, value: stored }));
  const hook = runHook(() => usePrivacySettings({ api, stamp: 0, invoke: async (...args) => { calls.push(args); return save(); } }));
  t.after(() => hook.unmount());
  await hook.settle();
  await hook.current.save(patch);
  await hook.settle();
  assert.deepEqual(calls, [['studio.settings.set', patch]]);
  const changed = { keepLocation: true, stripMetadata: false, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' };
  assert.deepEqual(hook.current.settings, changed);
  for (const failing of [async () => undefined, async () => { throw new Error('Offline'); }]) {
    save = failing;
    await hook.current.save({ stripMetadata: true });
    await hook.settle();
    assert.deepEqual([hook.current.settings, hook.current.saving, hook.current.failed], [changed, false, false]);
  }
});

test('a save on the Settings page or in Chat settings shows on the other at once, even when the next read fails', async t => {
  let stored = { ...saved };
  let online = true;
  const api = createApi(async () => online ? Response.json({ ok: true, value: stored }) : Response.json({ ok: false, code: 'unavailable', message: 'Busy' }));
  const session = { api, stamp: 0, invoke: async (_tool: string, patch: unknown) => stored = { ...stored, ...patch as Partial<typeof stored> } };
  const hook = runHook(() => ({
    chat: useAgentBehavior({ session, visible: true, activeRun: () => undefined, composer: { current: null }, t: key => key }),
    page: usePrivacySettings(session),
  }));
  t.after(() => hook.unmount());
  await hook.settle();
  online = false;
  const personal = () => hook.current.chat.ports.permissions.personalCliTools;
  personal()?.onChange({ enabled: false });
  await hook.settle();
  assert.equal(hook.current.page.settings?.personalCliTools, false);
  await hook.current.page.save({ personalCliTools: true });
  await hook.settle();
  assert.deepEqual([personal()?.enabled, hook.current.page.settings?.personalCliTools, hook.current.page.failed], [true, true, false]);
});

test('the chat dock and the Settings page opening together read the settings once, and both see a change', async t => {
  let stored = { ...saved };
  let reads = 0;
  const api = createApi(async () => { reads++; return Response.json({ ok: true, value: stored }); });
  const session = { api, stamp: 0, invoke: async () => undefined };
  const hook = runHook(() => ({
    chat: useAgentBehavior({ session, visible: true, activeRun: () => undefined, composer: { current: null }, t: key => key }),
    page: usePrivacySettings(session),
  }));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.equal(reads, 1);
  assert.equal(hook.current.page.settings?.keepLocation, true);
  assert.equal(hook.current.chat.ports.alwaysOn?.on, true);
  stored = { ...saved, keepLocation: false, alwaysOn: false };
  session.stamp++;
  hook.rerender();
  await hook.settle();
  assert.equal(hook.current.page.settings?.keepLocation, false);
  assert.equal(hook.current.chat.ports.alwaysOn?.on, false);
});
