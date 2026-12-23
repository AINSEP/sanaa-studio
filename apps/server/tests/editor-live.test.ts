import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveEditors } from '../src/adapters/editor-live/live.js';
import { createTransfers } from '../src/adapters/editor-live/transfers.js';

/** A page that answers every look with `output` and sends no picture. */
async function lookAt(output: object) {
  const sessions = { routes: [], invoke: async () => ({ output }) };
  const live = createLiveEditors({ sessions, transfers: createTransfers() });
  live.register({ moduleId: 'demo', version: '1.0.0', bindToken: 'token' });
  const page = await live.editors.connect({ moduleId: 'demo', version: '1.0.0', signal: new AbortController().signal });
  return page.commands!.look();
}

test('a page that could take no picture hands over its text and the reason', async () => {
  assert.deepEqual(await lookAt({ text: '{"clips":1}', missing: 'no frame was presented' }), { text: '{"clips":1}', missing: 'no frame was presented' });
});

test('a look that names no reason and sends no picture is still an error', async () => {
  await assert.rejects(lookAt({ text: '{"clips":1}' }), /did not send the document/);
});
