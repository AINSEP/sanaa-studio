import assert from 'node:assert/strict';
import test from 'node:test';
import { documentDigest } from '@sanaa/contracts';
import { createEditorDocument } from '../ui/document/index.js';

const origin = 'http://studio.test';
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array) => Buffer.from(value).toString();
type Sent = { type: string; name: string; bytes: ArrayBuffer };

/** PdfCraft's page as a list of tabs that writes each save differently, framed by a Studio page. */
function framedPdfCraft() {
  const tabs: { name: string; content: string }[] = [];
  const listeners = new Set<(event: unknown) => void>();
  let saves = 0;
  const post = (data: object, from: { origin?: string; source?: unknown } = {}) => {
    for (const listener of listeners) listener({ data, origin: from.origin ?? origin, source: from.source ?? view });
  };
  const key = ({ type, code }: { type: string; code: string }) => {
    const active = tabs.at(-1);
    if (type !== 'keydown' || !active) return;
    if (code === 'KeyW') tabs.pop();
    else queueMicrotask(() => post({ type: 'pdfcraft:save', name: active.name, bytes: bytes(active.content + '#' + ++saves).buffer }));
  };
  const view = {
    KeyboardEvent: class { constructor(readonly type: string, readonly init: { code: string }) {} },
    document: { getElementById: () => ({ focus() {}, dispatchEvent: (event: { type: string; init: { code: string } }) =>
      key({ type: event.type, code: event.init.code }) }) },
    postMessage: ({ name, bytes: sent }: Sent) => tabs.push({ name, content: text(new Uint8Array(sent)) }),
  };
  const host = {
    location: { origin }, navigator: { platform: 'MacIntel' },
    setTimeout: (done: () => void) => setTimeout(done, 5), clearTimeout,
    addEventListener: (_type: string, listener: (event: unknown) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: unknown) => void) => listeners.delete(listener),
  };
  const frame = { contentWindow: view, ownerDocument: { defaultView: host, visibilityState: 'visible', activeElement: null } };
  return { frame: frame as unknown as HTMLIFrameElement, tabs, post };
}

test('a swap replaces the document although PdfCraft saves it differently each time, and not after a hand edit', async () => {
  const page = framedPdfCraft();
  const editor = createEditorDocument(page.frame);
  const changes: string[] = [];
  const stop = editor.watch!({ changed: () => changes.push('changed'), saveRequested: () => changes.push('save') });
  page.post({ type: 'pdfcraft:ready' });
  await editor.open({ name: 'a.pdf', bytes: bytes('one') });

  const edited = await editor.save();
  const swapped = await editor.replace({ expected: await documentDigest(edited.bytes), next: { name: 'a.pdf', bytes: bytes('two') } });
  assert.equal(swapped.replaced, true);
  assert.deepEqual(page.tabs.map(tab => tab.content), ['two']);

  const again = await editor.save();
  page.post({ type: 'pdfcraft:dirty', dirty: true });
  page.post({ type: 'pdfcraft:dirty', dirty: false });
  const refused = await editor.replace({ expected: await documentDigest(again.bytes), next: { name: 'a.pdf', bytes: bytes('three') } });
  assert.equal(refused.replaced, false);
  assert.deepEqual(page.tabs.map(tab => tab.content), ['two']);
  assert.deepEqual(changes, ['changed']);
  stop();
});

test('only the framed editor is heard, and a save the owner made asks Studio to file it', async () => {
  const page = framedPdfCraft();
  const editor = createEditorDocument(page.frame);
  const heard: string[] = [];
  editor.watch!({ changed: () => heard.push('changed'), saveRequested: () => heard.push('save') });
  page.post({ type: 'pdfcraft:save' }, { origin: 'http://elsewhere.test' });
  page.post({ type: 'pdfcraft:save' }, { source: {} });
  assert.deepEqual(heard, []);
  page.post({ type: 'pdfcraft:save' });
  assert.deepEqual(heard, ['save']);
});
