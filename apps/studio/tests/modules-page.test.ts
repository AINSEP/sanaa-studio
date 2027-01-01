import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { exampleId, type EngineJob, type ModuleEngine } from '@sanaa/contracts';
import { dictionaries } from '../src/i18n.js';
import { ModulesPage } from '../src/pages/ModulesPage.js';
import { createApi } from '../src/shared/api.js';
import { useModuleCatalog } from '../src/modules/catalog.js';
import { runHook } from './run-hook.js';

const invoke = async () => assert.fail('Rendering a listing must not start a tool');
const session = { api: createApi(fetch), invoke };
const job: EngineJob = {
  id: exampleId, moduleId: 'demo', state: 'running', phase: 'downloading', bytes: 3_000_000, total: 8_000_000,
  message: null, errorId: null, updatedAt: 1,
};

function listing(engine: ModuleEngine, installed = false) {
  return renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en',
    children: createElement(ModulesPage, { session, changed: () => undefined, useModulesHook: () => ({
      items: [{ id: 'demo', label: 'Demo', description: 'Example engine', version: '2.0.0', installed, engine }],
      status: 'ready' as const, retry: invoke, busy: undefined, add: invoke, remove: invoke, install: invoke, cancel: invoke, unchecked: {}, recheck: () => undefined,
    }) }),
  }));
}

test('a running engine download shows exact progress and only offers cancellation', () => {
  const html = listing({ state: 'installing', version: '2.0.0', job });
  assert.match(html, /<progress value="3000000" max="8000000" aria-label="Engine download"><\/progress>/);
  assert.match(html, /Downloading 3 MB of 8 MB/);
  assert.match(html, /<button[^>]*>Cancel<\/button>/);
  assert.doesNotMatch(html, /<button[^>]*>(?:Add|Install[^<]*|Remove)<\/button>/);
});

test('a failed install shows its incident and offers another download', () => {
  const html = listing({ state: 'absent', version: '2.0.0', sizeBytes: job.total,
    job: { ...job, state: 'failed', phase: 'verifying', message: 'Engine rejected', errorId: 'incident-42' },
  });
  assert.match(html, /role="alert">Engine rejected \(incident-42\)<\/p>/);
  assert.match(html, /<button[^>]*>Install \(8 MB\)<\/button>/);
});

test('an engine without a platform build explains the reason and disables Add', () => {
  const html = listing({ state: 'unavailable_platform', version: '2.0.0', reason: 'No build for this platform' });
  assert.match(html, /No build for this platform/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Add<\/button>/);
});

test('a refresh retained by an old module job cannot cancel the current catalog request', async context => {
  let staleReads = 0;
  let api = createApi(async () => { staleReads++; return Response.json([]); });
  const hook = runHook(() => useModuleCatalog(api));
  context.after(() => hook.unmount());
  const staleRefresh = hook.current.refresh;
  api = createApi(async () => Response.json([]));
  hook.rerender();
  const current = hook.current.refresh();
  await staleRefresh();
  assert.equal(staleReads, 0);
  assert.deepEqual(await current, []);
  await hook.settle();
  assert.equal(hook.current.status, 'ready');
});
