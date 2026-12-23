import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { UiKitProvider } from '@jini-ai/ui/react-kit';
import { uiKit } from '@jini-ai/ui-kit/react/ui-binding';
import { createApi } from '../src/shared/api.js';
import { Assistant } from '../src/shared/assistant.js';
import { ReadProvider } from '../src/shared/hooks.js';
import { dictionaries } from '../src/i18n.js';

const id = '00000000-0000-4000-8000-000000000001';
const chats = { active: { id, messages: [] }, rows: [], loading: false, failure: '', reload: async () => undefined,
  refreshList: async () => undefined, select: async () => undefined, newChat: async () => undefined, adopt: async () => undefined,
  rename: async () => undefined, remove: async () => [] };
const agents = [{ id: 'claude', name: 'Claude Code', available: true,
  models: [{ id: 'claude-sonnet-5', label: 'Sonnet' }], reasoningOptions: [{ id: 'high', label: 'High' }] }];
const session = { api: createApi(fetch), invoke: async () => undefined, refresh: () => undefined, setNotice: () => undefined };
const inventory = { providers: [], selected: 'claude' as const, checking: false, failed: false as const, rescan: async () => undefined };

function render(folder: { available: boolean; reason?: string }, stored = {}, inventoried = { agents, scanningAgents: false }) {
  const assistant = createElement(Assistant, { session: session as never, inventory, visible: true, close: () => undefined,
    useConversationsHook: () => chats as never, Voice: () => createElement('button', { 'aria-label': 'Microphone' }),
    controlHooks: {
      useSettingsHook: () => ({ stored, loaded: true, failed: false as const, save: () => undefined, reload: async () => undefined }),
      useRuntimeHook: () => ({ ...inventoried, rescanAgents: async () => undefined }) as never,
      useFolderStatusHook: () => folder,
    } });
  return renderToStaticMarkup(createElement(UiKitProvider, { kit: uiKit, children:
    createElement(I18nProvider, { dictionaries, initialLocale: 'en', children: createElement(ReadProvider, null, assistant) }) }));
}
/** The composer's buttons, in document order, by accessible name. */
function footer(html: string) {
  const composer = html.slice(html.indexOf('class="jini-composer-footer"'));
  return [...composer.matchAll(/<button[^>]*?aria-label="([^"]*)"/g)].map(match => match[1]);
}

test('the composer has every control, the mic in the leading slot, then model, effort and send', () => {
  const html = render({ available: true });
  assert.deepEqual(footer(html), ['Attach files', 'Microphone', 'Set working directory', 'Choose agent', 'Model: Sonnet', 'Reasoning: High', 'Send']);
});

test('the row holds the model and effort room only until the first model list', async () => {
  assert.match(render({ available: true }, {}, { agents: [], scanningAgents: true }), /studio-chat-reading-models/);
  assert.doesNotMatch(render({ available: true }, {}, { agents, scanningAgents: true }), /studio-chat-reading-models/);
  assert.doesNotMatch(render({ available: true }, {}, { agents: [], scanningAgents: false }), /studio-chat-reading-models/);
  const css = await readFile(new URL('../src/themes/chat.css', import.meta.url), 'utf8');
  assert.match(css, /\.studio-chat-reading-models [^{]*:not\(:has\(\.jini-runtime-dropup-trigger\)\) \{ width: 182px; \}/);
});

test('Jini draws the folder button after the slot, so the sheet orders it back beside the attach button', async () => {
  const css = await readFile(new URL('../src/themes/chat.css', import.meta.url), 'utf8');
  assert.match(css, /\.jini-composer-footer-leading \{[^}]*order: 1/);
  assert.match(css, /\.jini-composer-footer-trailing \{[^}]*order: 2/);
});

test('without a folder chooser the folder button stays in place, disabled, saying why', () => {
  const reason = 'No folder chooser on this computer.';
  const html = render({ available: false, reason });
  assert.deepEqual(footer(html).slice(0, 3), ['Attach files', 'Set working directory', 'Microphone']);
  assert.match(html, /ri-folder-upload-line/);
  assert.match(html, new RegExp('aria-disabled="true" aria-label="Set working directory" title="' + reason.replace('.', '\\.') + '"'));
});

test('a saved folder is named on its button and marked on the chat', () => {
  const html = render({ available: true }, { folder: '/work/posters' });
  assert.match(html, /title="\/work\/posters"/);
  assert.match(html, /ri-folder-upload-line/);
  assert.match(html, /studio-chat-has-folder/);
});
