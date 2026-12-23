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
  assert.match(html, /role="alert"[^>]*>Studio could not read the complete Library list\./);
});
