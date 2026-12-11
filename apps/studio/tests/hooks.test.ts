import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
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
