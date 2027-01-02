import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { swapDocument, type DocumentPage, type EditorDocumentPort } from '@sanaa/contracts';
import { swap } from '../src/editor-frame/live.js';

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array) => Buffer.from(value).toString();

test('an edit that lands after the server stopped waiting for it is not left in the editor', async () => {
  const tabs = ['one'];
  const editor: DocumentPage = {
    open: async next => { tabs.push(text(next.bytes)); },
    save: async () => ({ name: 'Beach.psd', bytes: bytes(tabs.at(-1)!) }),
    close: async () => { tabs.pop(); },
  };
  const document_ = { replace: request => { assert.equal(request.stepCount, 5); return swapDocument(editor, request); } } as EditorDocumentPort;
  // The server closes a call's transfers when it gives up on it, and then takes nothing for them.
  const api = { editors: { read: async () => bytes('two'), write: async () => { throw new Error('The editor could not reach Studio.'); } } };
  const page = { document_, api, unsaved: { changed: () => undefined }, guardsLeaving: () => false } as unknown as Parameters<typeof swap>[0];
  const expected = createHash('sha256').update('one').digest('hex');
  const input = { stepCount: 5, transfer: randomUUID(), name: 'Beach.psd', expected, reply: randomUUID() };
  await assert.rejects(swap(page, input), /could not reach Studio/);
  assert.deepEqual(tabs, ['one']);
});
