import assert from 'node:assert/strict';
import test from 'node:test';
import { editorClaims } from '../src/editor-frame/claims.js';
import { useDocumentActions, useEditorPageContext } from '../src/editor-frame/hooks.js';
import type { EditorDocuments } from '../src/module-views.js';
import type { StudioApi } from '../src/shared/api.js';
import { useTools, type Session } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

test('a success notice leaves by itself and a failure stays', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const tools = runHook(() => useTools({} as StudioApi, () => (key: string) => key));
  const after = async (ms: number) => {
    await tools.settle();
    t.mock.timers.tick(ms);
    await tools.settle();
    return tools.current.notice;
  };
  tools.current.setSuccess('Saved.');
  assert.equal(await after(3_000), 'Saved.');
  tools.current.setSuccess('Saved.');
  assert.equal(await after(2_000), 'Saved.');
  assert.equal(await after(3_000), '');
  tools.current.setNotice('Failed.');
  assert.equal(await after(60_000), 'Failed.');
  tools.unmount();
});

test('an editor page tells the assistant that it is where the owner is', async () => {
  const calls: unknown[] = [];
  const api = { invoke: async (id: string, input: unknown) => { calls.push([id, input]); return { ok: true }; } } as unknown as StudioApi;
  const page = runHook(() => useEditorPageContext({ api, route: '/modules/pdfcraft/editor' }));
  await page.settle();
  assert.deepEqual(calls, [['studio.context.set', { route: '/modules/pdfcraft/editor', selectedIds: [], visibleIds: [] }]]);
  page.unmount();
});

test('saving from the Library menu shows what the save had to say about the file', async () => {
  const shown: string[] = [];
  const results: unknown[] = [
    { resultAssetIds: ['one'], notices: ['The file was saved with its metadata.'] },
    { resultAssetIds: ['two'], notices: [] },
  ];
  const session = { invoke: async () => results.shift(), setNotice: () => assert.fail('The save succeeded.'), setSuccess: (text: string) => { shown.push(text); } };
  const unmount = editorClaims.mount('demo', { claim: async () => undefined, claimNow: () => undefined });
  const documents = { saveTool: 'demo.document.save', openTool: 'demo.document.open' } as EditorDocuments;
  const actions = runHook(() => useDocumentActions('demo', documents, session as unknown as Session));
  assert.equal(await actions.current.save(), true);
  assert.equal(await actions.current.save(), true);
  assert.deepEqual(shown, ['Saved to the Library as a new item. The file was saved with its metadata.', 'Saved to the Library as a new item.']);
  actions.unmount();
  unmount();
});
