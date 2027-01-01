import assert from 'node:assert/strict';
import test from 'node:test';
import { readLibraryPages } from '../src/shared/library-reads.js';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { exampleId } from '@sanaa/contracts';
import { CraftAssets, useCraftAssets } from '../src/pages/craft-workspace.js';
import { runHook } from './run-hook.js';

test('reads past the first hundred Library items using the returned cursor', async () => {
  const first = Array.from({ length: 100 }, (_, i) => i);
  const calls: (string | undefined)[] = [];
  const list = await readLibraryPages(async after => {
    calls.push(after);
    return after ? { items: [100] } : { items: first, next: 'last-id' };
  });
  assert.deepEqual(calls, [undefined, 'last-id']);
  assert.deepEqual(list.items, [...first, 100]);
});

test('a Craft picker keeps assets it read and shows that a later Library page failed', async t => {
  const item = { id: exampleId, name: 'Sample artwork', blob: 'a'.repeat(64), mime: 'image/png',
    bytes: 10, folderId: null, trashedAt: null, createdAt: 0, probe: {}, provenance: null } as const;
  const read = async (_tool: string, input: unknown) =>
    (input as { after?: string }).after ? undefined : { items: [item], next: exampleId };
  const accepts = () => true;
  const hook = runHook(() => useCraftAssets(read, undefined, { accepts }));
  t.after(() => hook.unmount());
  await hook.settle();
  const html = renderToStaticMarkup(createElement(I18nProvider, { dictionaries: { en: {} }, initialLocale: 'en',
    children: createElement(CraftAssets, { assets: hook.current }) }));
  assert.match(html, /Sample artwork/);
  assert.match(html, /role="alert"><p[^>]*>Studio could not read the complete Library list\./);
});

import { useCraftAssets as usePicker } from '../src/pages/CraftPageControls.js';

test('a malformed first page is distinct from an empty picker and can be retried', async t => {
  let valid = false;
  const read = async () => valid ? { items: [] } : { items: false };
  const hook = runHook(() => usePicker(read, 'project', undefined));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.equal(hook.current.result?.state, 'failed');
  valid = true;
  await hook.current.retry();
  await hook.settle();
  assert.equal(hook.current.result.state, 'ready');
});

test('a later picker failure retains the cursor and diagnostic reference', async t => {
  const read = Object.assign(async () => ({ items: [], next: exampleId }), {
    outcome: async (_id: string, input: unknown) => (input as { after?: string }).after
      ? { ok: false as const, code: 'unavailable' as const, message: 'offline', errorId: 'ref' }
      : { ok: true as const, value: { items: [], next: exampleId } },
  });
  const hook = runHook(() => usePicker(read, 'audio', undefined));
  t.after(() => hook.unmount());
  await hook.settle();
  await hook.current.more?.();
  await hook.settle();
  assert.equal(hook.current.result?.state, 'incomplete');
  assert.equal(hook.current.result.errorId, 'ref');
  assert.ok(hook.current.more);
});

import { createApi } from '../src/shared/api.js';
import { useHostReads } from '../src/shared/hooks.js';

test('picker separates a malformed host reply from a disconnected request', async t => {
  let disconnected = false;
  const api = createApi(async () => {
    if (disconnected) throw new Error('offline');
    return Response.json({ unexpected: true });
  });
  const hook = runHook(() => usePicker(useHostReads(api, () => {}).read, 'audio'));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.match(JSON.stringify(hook.current.result), /tool_invalid_response/);
  disconnected = true;
  await hook.current.retry();
  await hook.settle();
  assert.match(JSON.stringify(hook.current.result), /disconnected/);
});

test('the all-pages workspace keeps the host failure reference', async t => {
  const api = createApi(async () => Response.json({ ok: false, code: 'unavailable', errorId: 'ref', message: 'offline' }));
  const accepts = () => true;
  const hook = runHook(() => useCraftAssets(useHostReads(api, () => {}).read, undefined, { accepts }));
  t.after(() => hook.unmount());
  await hook.settle();
  assert.equal(hook.current?.incomplete, true);
  assert.equal(hook.current?.problem?.errorId, 'ref');
});
