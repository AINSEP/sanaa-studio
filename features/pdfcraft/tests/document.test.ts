import assert from 'node:assert/strict';
import test from 'node:test';
import { documentDigest } from '@sanaa/contracts';
import { createEditorDocument } from '../ui/document/index.js';

const origin = 'http://studio.test';
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array) => Buffer.from(value).toString();
type Sent = { type: string; name: string; bytes: ArrayBuffer };

type Tab = { name: string; content: string; saves: number };
/** What the page's shortcuts act on: tabs, the one in front, and the file dialog. */
type Editor = {
  tabs: Tab[]; front?: Tab; picker?: FakePicker; modal: boolean; post: (data: object) => void;
  /** Set to have the next file picked open nothing, whatever its name. */
  refuseNextOpen?: boolean;
};
type FakePicker = { id: string; files?: { list: File[] }; dispatchEvent: (event: { type: string }) => void };

function show(editor: Editor, tab: Tab) {
  editor.tabs.push(tab);
  editor.front = tab;
}

/** File > Open: the file picked here is shown in front. A file named `broken.pdf` opens nothing. */
function picker(editor: Editor): FakePicker {
  const input: FakePicker = { id: 'rfd-input', dispatchEvent: ({ type }) => {
    const file = type === 'change' ? input.files?.list[0] : undefined;
    void Promise.resolve(file?.arrayBuffer()).then(data => {
      delete editor.picker;
      if (!file || file.name === 'broken.pdf') return;
      if (editor.refuseNextOpen) editor.refuseNextOpen = false;
      else show(editor, { name: file.name, content: text(new Uint8Array(data!)), saves: 0 });
    });
  } };
  return input;
}

/** PdfCraft writes the first save of a file back as it was; later ones here differ. */
function savePosted(editor: Editor, tab: Tab) {
  const content = tab.saves++ ? tab.content + '#' + tab.saves : tab.content;
  queueMicrotask(() => editor.post({ type: 'pdfcraft:save', name: tab.name, bytes: bytes(content).buffer }));
}

function shortcut(editor: Editor, code: string) {
  if (editor.modal) return;
  if (code === 'KeyO') editor.picker = picker(editor);
  else if (editor.front && code === 'KeyS') savePosted(editor, editor.front);
  else if (editor.front && code === 'KeyW') {
    editor.tabs.splice(editor.tabs.indexOf(editor.front), 1);
    delete editor.front;
    const next = editor.tabs.at(-1);
    if (next) editor.front = next;
  }
}

/** The editor's own window. A posted file opens behind whatever is already open, as PdfCraft does it. */
function editorView(editor: Editor) {
  const canvas = { focus() {}, dispatchEvent: (event: { type: string; init: { code: string } }) => {
    if (event.type === 'keydown') shortcut(editor, event.init.code);
  } };
  return {
    KeyboardEvent: class { constructor(readonly type: string, readonly init: { code: string }) {} },
    Event: class { constructor(readonly type: string) {} },
    File,
    DataTransfer: class { list: File[] = []; items = { add: (file: File) => this.list.push(file) }; get files() { return { list: this.list }; } },
    HTMLInputElement: class { click() {} },
    document: { getElementById: (id: string) => id === 'rfd-input' ? editor.picker ?? null : canvas },
    postMessage: ({ name, bytes: sent }: Sent) => {
      const tab = { name, content: text(new Uint8Array(sent)), saves: 0 };
      if (editor.tabs.length) editor.tabs.push(tab);
      else show(editor, tab);
    },
  };
}

/** The editor framed by a Studio page. */
function framedPdfCraft() {
  const listeners = new Set<(event: unknown) => void>();
  const post = (data: object, from: { origin?: string; source?: unknown } = {}) => {
    for (const listener of listeners) listener({ data, origin: from.origin ?? origin, source: from.source ?? view });
  };
  const editor: Editor = { tabs: [], modal: false, post };
  const view = editorView(editor);
  const host = {
    location: { origin }, navigator: { platform: 'MacIntel' },
    setTimeout: (done: () => void) => setTimeout(done, 5), clearTimeout,
    addEventListener: (_type: string, listener: (event: unknown) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: unknown) => void) => listeners.delete(listener),
  };
  const frame = { contentWindow: view, ownerDocument: { defaultView: host, visibilityState: 'visible', activeElement: null } };
  const contents = () => editor.tabs.map(tab => tab.content);
  return { frame: frame as unknown as HTMLIFrameElement, editor, post, contents };
}

/** A framed editor that has reported ready, with its driver. */
function readyPdfCraft() {
  const page = framedPdfCraft();
  const editor = createEditorDocument(page.frame);
  page.post({ type: 'pdfcraft:ready' });
  return { page, editor };
}

test('each file Studio opens comes to the front, not a background tab', async () => {
  const { page, editor } = readyPdfCraft();
  await editor.open({ name: 'a.pdf', bytes: bytes('one') });
  await editor.open({ name: 'b.pdf', bytes: bytes('two') });
  assert.equal(page.editor.front?.content, 'two');
  assert.equal((await editor.save()).name, 'b.pdf');
});

test('a failed swap leaves the previous document in front and no other tab', async () => {
  const { page, editor } = readyPdfCraft();
  await editor.open({ name: 'a.pdf', bytes: bytes('one') });
  const current = await editor.save();
  const next = { name: 'a.pdf', bytes: bytes('two') };
  page.editor.refuseNextOpen = true;
  await assert.rejects(editor.replace({ expected: await documentDigest(current.bytes), next }), /did not open/);
  assert.equal(page.editor.refuseNextOpen, false, 'The swap reached the open that fails.');
  assert.equal(page.contents().length, 1);
  assert.equal(page.editor.front?.name, 'a.pdf');
});

test('a swap under another name is not made and leaves the previous document untouched', async () => {
  const { page, editor } = readyPdfCraft();
  await editor.open({ name: 'a.pdf', bytes: bytes('one') });
  const current = await editor.save();
  const next = { name: 'b.pdf', bytes: bytes('two') };
  const result = await editor.replace({ expected: await documentDigest(current.bytes), next });
  assert.equal(result.replaced, false);
  assert.deepEqual(page.contents(), ['one']);
  assert.equal(page.editor.front?.name, 'a.pdf');
});

test('an open that a dialog blocks fails clearly and leaves no file dialog', async t => {
  const { page, editor } = readyPdfCraft();
  page.editor.modal = true;
  let now = Date.now();
  t.mock.method(Date, 'now', () => now += 1_000);
  await assert.rejects(editor.open({ name: 'a.pdf', bytes: bytes('one') }), /Close any open dialog/);
  assert.equal(page.editor.picker, undefined);
  assert.deepEqual(page.contents(), []);
});

test('a swap replaces the document although PdfCraft saves it differently later, and not after a hand edit', async () => {
  const { page, editor } = readyPdfCraft();
  const changes: string[] = [];
  const stop = editor.watch!({ changed: () => changes.push('changed'), saveRequested: () => changes.push('save') });
  await editor.open({ name: 'a.pdf', bytes: bytes('one') });

  const edited = await editor.save();
  const swapped = await editor.replace({ expected: await documentDigest(edited.bytes), next: { name: 'a.pdf', bytes: bytes('two') } });
  assert.equal(swapped.replaced, true);
  assert.deepEqual(page.contents(), ['two']);

  const again = await editor.save();
  page.post({ type: 'pdfcraft:dirty', dirty: true });
  page.post({ type: 'pdfcraft:dirty', dirty: false });
  const refused = await editor.replace({ expected: await documentDigest(again.bytes), next: { name: 'a.pdf', bytes: bytes('three') } });
  assert.equal(refused.replaced, false);
  assert.deepEqual(page.contents(), ['two']);
  assert.deepEqual(changes, ['changed']);
  stop();
});

test('a failed open over hand edits reports them again, because looking for the file saved them unfiled', async () => {
  const { page, editor } = readyPdfCraft();
  await editor.open({ name: 'a.pdf', bytes: bytes('one') });
  let changed = 0;
  const stop = editor.watch!({ changed: () => { changed += 1; }, saveRequested: () => undefined });
  const broken = { name: 'broken.pdf', bytes: bytes('two') };
  await assert.rejects(editor.open(broken), /did not open/);
  assert.equal(changed, 0);
  page.post({ type: 'pdfcraft:dirty', dirty: true });
  await assert.rejects(editor.open(broken), /did not open/);
  assert.equal(changed, 2);
  stop();
});

test('the editor counts as loading until PdfCraft reports itself', async () => {
  const page = framedPdfCraft();
  let loaded = false;
  const editor = createEditorDocument(page.frame);
  const waiting = editor.loaded!().then(() => { loaded = true; });
  await Promise.resolve();
  assert.equal(loaded, false);
  page.post({ type: 'pdfcraft:ready' });
  await waiting;
  assert.equal(loaded, true);
});

test('a PdfCraft that fails to start says so to whoever is waiting for it', async () => {
  const page = framedPdfCraft();
  const editor = createEditorDocument(page.frame);
  const waiting = editor.loaded!();
  page.post({ type: 'pdfcraft:failed', error: 'no GPU' });
  assert.equal(await waiting, false);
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
