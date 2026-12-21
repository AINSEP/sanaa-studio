import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { LocalAccess, LocalAccessIndicator } from '../src/pages/LocalAccess.js';
import { createApi } from '../src/shared/api.js';
import { dictionaries } from '../src/i18n.js';

type Status = Parameters<typeof LocalAccess>[0]['status'];
const session = { api: createApi(async () => assert.fail('Rendering must not fetch a credential')),
  invoke: async () => assert.fail('Rendering must not change access') };

function settings(status?: Status) {
  return renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en',
    children: createElement(LocalAccess, { status, session }),
  }));
}

test('local access reports pending state without offering a settings change', () => {
  const html = settings();
  assert.match(html, /role="status">Checking local access…<\/p>/);
  assert.doesNotMatch(html, /<button|MCP bearer token/);
});

test('a locked owner session can request open access and sees MCP credential instructions', () => {
  const html = settings({ localAccess: 'locked', canManage: true });
  assert.match(html, /<h2>Local access locked<\/h2>/);
  assert.match(html, /<button[^>]*>Request to open local access<\/button>/);
  assert.match(html, /<h3>MCP bearer token<\/h3>/);
});

test('a locked non-owner session gets the pairing instructions without owner controls', () => {
  const html = settings({ localAccess: 'locked', canManage: false });
  assert.match(html, /Open the Studio launcher or use the locked-mode pairing link printed by the server\./);
  assert.doesNotMatch(html, /<button|MCP bearer token/);
});

test('an open owner session can lock access and the indicator describes the current state', () => {
  const html = settings({ localAccess: 'open', canManage: true });
  assert.match(html, /<button[^>]*>Lock local access<\/button>/);
  assert.doesNotMatch(html, /MCP bearer token/);
  const indicator = renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en',
    children: createElement(LocalAccessIndicator, { mode: 'open' }),
  }));
  assert.match(indicator, /role="status" title="Local access">Local access open<\/span>/);
});
