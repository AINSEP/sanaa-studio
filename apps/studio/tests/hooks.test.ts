import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { createApi } from '../src/shared/api.js';
import { SettingsPage } from '../src/pages/SettingsPage.js';
import { ModulesPage } from '../src/pages/ModulesPage.js';
import { dictionaries } from '../src/i18n.js';
import { ProviderCard, type useChatInventory } from '../src/shared/chat-providers.js';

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
  const html = render(createElement(SettingsPage, { session, inventory, openAppearance: () => undefined, useTHook: useFakeT,
    usePrivacySettingsHook(input) {
      assert.equal(input, session);
      calls++;
      return { settings: undefined, saving: false, failed: false, save: async () => undefined };
    },
  }));
  assert.equal(calls, 1);
  assert.match(html, /fake Open Appearance/);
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
