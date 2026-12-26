import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import type { ModuleViewHost } from '@sanaa/contracts';
import { CraftPanel } from '../src/pages/CraftPage.js';
import { dictionaries } from '../src/i18n.js';

const noop = async () => undefined;
const host: ModuleViewHost = { t: key => key, read: noop, invoke: noop, followJob: () => () => undefined };

function panel(inspectResult: string, inspect = true) {
  return renderToStaticMarkup(createElement(I18nProvider, {
    dictionaries, initialLocale: 'en',
    children: createElement(CraftPanel, {
      page: { host, formats: ['png'], inspect: inspect ? noop : undefined },
      listing: { items: [], next: 'next', loadMore: noop },
      actions: { inspectAsset: noop, inspectResult, exportAsset: noop, job: undefined },
    }),
  }));
}

test('inspection details are collapsed below the controls and keyboard reachable when opened', () => {
  const html = panel('engine output\n'.repeat(500));
  const details = html.indexOf('<details>');
  assert.ok(details > html.indexOf('Export to Library'));
  assert.ok(details > html.indexOf('Next page'));
  assert.match(html, /<details><summary>Inspection result<\/summary>/);
  assert.match(html, /<pre[^>]*tabindex="0"[^>]*role="region"[^>]*aria-label="Inspection result"[^>]*max-height:20rem/);
});

test('the Inspect and Export asset pickers have distinct labels and the export-only page has no Inspect control', () => {
  const both = panel('');
  assert.match(both, /<label>Library asset to inspect<select[^>]*name="craft-inspect-asset"/);
  assert.match(both, /<label>Library asset to export<select[^>]*name="craft-export-asset"/);
  assert.doesNotMatch(both, /<details/);
  const exportOnly = panel('', false);
  assert.doesNotMatch(exportOnly, /craft-inspect-asset/);
  assert.match(exportOnly, /<label>Library asset to export<select/);
});
