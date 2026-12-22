import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { createApi } from '../src/shared/api.js';
import { SettingsPage } from '../src/pages/SettingsPage.js';
import { ModulesPage } from '../src/pages/ModulesPage.js';
import { dictionaries } from '../src/i18n.js';
import { ProviderCard, switchFailure, type useChatInventory } from '../src/shared/chat-providers.js';
import { useTools } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

const render = (children: ReactNode) => renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children }));
const useFakeT = () => (key: string) => 'fake ' + key;
const inventory: ReturnType<typeof useChatInventory> = {
  providers: [{ id: 'codex', installed: false, auth: 'unknown' }], selection: { agentId: 'local' },
  checking: false, failed: false, rescan: async () => undefined, select: () => undefined,
};

test('provider rows and setup instructions use the translation hook supplied to the card', () => {
  const html = render(createElement(ProviderCard, { model: inventory, useTHook: useFakeT }));
  assert.match(html, /fake Not installed/);
  assert.match(html, /fake Connect a subscription CLI/);
});

const session = { api: createApi(fetch), invoke: async () => undefined };

test('Settings uses the injected privacy and translation hooks', () => {
  let calls = 0;
  const html = render(createElement(SettingsPage, { session, inventory, useTHook: useFakeT,
    diagnostics: {} as never, appearance: {} as never,
    usePrivacySettingsHook(input) {
      assert.equal(input, session);
      calls++;
      return { settings: undefined, saving: false, failed: false, save: async () => undefined };
    },
  }));
  assert.equal(calls, 1);
  assert.match(html, /<option value="appearance">fake Appearance<\/option>/);
  assert.match(html, /fake CLI providers/);
});

test('Modules passes the session and refresh callback to its injected hook', () => {
  const changed = () => undefined;
  const action = async () => undefined;
  const html = render(createElement(ModulesPage, { session, changed, useModulesHook(input, refresh) {
    assert.equal(input, session);
    assert.equal(refresh, changed);
    return { items: [], status: 'ready', retry: action, busy: undefined, add: action, remove: action, install: action, cancel: action };
  } }));
  assert.match(html, /No modules are available/);
});

test('navigation and calls already running do not clear a failure; the next action does', async () => {
  const replies = new Map<string, (ok: boolean) => void>();
  const api = createApi((_url, init) => new Promise(resolve => {
    const { id } = JSON.parse(String(init?.body)) as { id: string };
    replies.set(id, ok => resolve(Response.json(ok ? { ok, value: null } : { ok, code: 'incident', message: 'Failed.' })));
  }));
  const hook = runHook(() => useTools(api, useFakeT));
  const answer = async (id: string, ok: boolean) => { replies.get(id)!(ok); await hook.settle(); };
  void hook.current.invoke('asset.rename', {});
  void hook.current.invoke('asset.list', {});
  await answer('asset.rename', false);
  await answer('asset.list', true);
  assert.equal(hook.current.notice, 'Failed.');
  void hook.current.invoke('studio.navigate', {});
  await answer('studio.navigate', true);
  assert.equal(hook.current.notice, 'Failed.');
  void hook.current.invoke('asset.move', {});
  await answer('asset.move', true);
  assert.equal(hook.current.notice, '');
  hook.unmount();
});

test('a refused CLI switch has a message for the chat', () => {
  assert.match(switchFailure('select')!, /could not switch the CLI/);
  assert.equal(switchFailure('check'), undefined);
  assert.equal(switchFailure(false), undefined);
});
