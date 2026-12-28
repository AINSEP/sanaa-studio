import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { settingsDefaults } from '@sanaa/contracts';
import { PrivacySettings, savePrivacyPatch, usePrivacySettings } from '../src/pages/PrivacySettings.js';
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

test('metadata saves only its patch and a refusal or connection failure restores both fields', async () => {
  const patch = { stripMetadata: false };
  const calls: unknown[] = [];
  const next = await savePrivacyPatch({ patch, saved, invoke: async (...args) => {
    calls.push(args);
    return { ...saved, ...patch };
  } });
  assert.deepEqual(calls, [['studio.settings.set', patch]]);
  assert.deepEqual(next, { keepLocation: true, stripMetadata: false, personalCliTools: true, fullCliAccess, cliCapabilities, alwaysOn: true, stopOnExit: false, historyCompaction: true, reloadEditorsOnTheme: false, localAccess: 'open' });
  assert.equal(await savePrivacyPatch({ patch, saved, invoke: async () => undefined }), saved);
  assert.equal(await savePrivacyPatch({ patch, saved, invoke: async () => { throw new Error('Offline'); } }), saved);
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
