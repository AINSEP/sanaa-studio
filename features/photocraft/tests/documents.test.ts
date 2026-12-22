import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Refusal, swapDocument, type DocumentPage, type EditorDocument, type EditorDocumentPort, type ModuleServices } from '@sanaa/contracts';
import { editorSession } from '@sanaa/craft/editor';
import { fakePhotoEngine } from '../testing/index.js';

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array) => Buffer.from(value).toString();
const sha = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const steps = [{ command: 'image.adjustments.invert', params: {} }];
const signal = new AbortController().signal;
const refusedWith = (pattern: RegExp) => (error: unknown) => error instanceof Refusal && pattern.test(error.message);

/** An editor tab in memory. `afterSave` stands for the owner working while a call runs. */
function editorTab(start: string, afterSave: (tab: { current: EditorDocument }, saves: number) => void = () => undefined) {
  const tab: { current: EditorDocument } = { current: { name: 'Beach.psd', bytes: bytes(start) } };
  let saves = 0;
  const editor: EditorDocumentPort = {
    open: async next => { tab.current = next; },
    save: async () => { const saved = tab.current; afterSave(tab, ++saves); return saved; },
    replace: async ({ expected, next }) => {
      if (sha(tab.current.bytes) !== expected) return { replaced: false, current: tab.current };
      tab.current = next;
      return { replaced: true, saved: next };
    },
  };
  return { editor, tab };
}
/** The session tools use, over this editor tab. */
function working(editor: EditorDocumentPort) {
  const live = { ...editor, saved: async () => undefined };
  const session = editorSession({ editors: { connect: async () => live }, moduleId: 'photocraft', version: '1.0.0', signal, services: {} as ModuleServices });
  const { engine } = fakePhotoEngine();
  return {
    edit: () => session.run({}, open => session.edit(open, current => engine.document({ bytes: current, steps, signal }))),
    revert: () => session.run({}, session.revert),
  };
}
const edit = (editor: EditorDocumentPort) => working(editor).edit();

test('a document changed while the AI edit ran gets the edit redone on top of the owner\'s work', async () => {
  const { editor, tab } = editorTab('start', (open, saves) => {
    if (saves === 1) open.current = { ...open.current, bytes: bytes('start+hand') };
  });
  await edit(editor);
  assert.equal(text(tab.current.bytes), 'start+hand+image.adjustments.invert');
});

test('an edit is not carried to another document, and gives up while the document keeps changing', async () => {
  const switched = editorTab('start', (open, saves) => { if (saves === 1) open.current = { name: 'Other.psd', bytes: bytes('other') }; });
  await assert.rejects(edit(switched.editor), refusedWith(/different document/));
  assert.equal(text(switched.tab.current.bytes), 'other');

  let strokes = 0;
  const busy = editorTab('start');
  const replace = busy.editor.replace;
  busy.editor.replace = request => {
    busy.tab.current = { ...busy.tab.current, bytes: bytes('stroke ' + ++strokes) };
    return replace(request);
  };
  await assert.rejects(edit(busy.editor), refusedWith(/kept changing/));
  assert.equal(text(busy.tab.current.bytes), 'stroke 3');
});

test('revert puts back the document before the AI edit, unless it changed since', async () => {
  const { editor, tab } = editorTab('start');
  const work = working(editor);
  await work.edit();
  await work.revert();
  assert.equal(text(tab.current.bytes), 'start');
  await assert.rejects(work.revert(), refusedWith(/no AI edit/));

  await work.edit();
  tab.current = { ...tab.current, bytes: bytes('hand work after the edit') };
  await assert.rejects(work.revert(), refusedWith(/changed after/));
  assert.equal(text(tab.current.bytes), 'hand work after the edit');
});

/** A PhotoCraft page as a list of tabs; the last one is active. */
function tabbedPage(start: string, refuses?: string, unsaveable?: string) {
  const tabs: EditorDocument[] = [{ name: 'Beach.psd', bytes: bytes(start) }];
  const page: DocumentPage = {
    open: async next => {
      if (text(next.bytes) === refuses) throw new Error('PhotoCraft could not open it.');
      tabs.push(next);
    },
    save: async () => {
      if (text(tabs.at(-1)!.bytes) === unsaveable) throw new Error('PhotoCraft did not save.');
      return tabs.at(-1)!;
    },
    close: async () => { tabs.pop(); },
  };
  return { page, names: () => tabs.map(tab => text(tab.bytes)) };
}
const swapTo = (page: DocumentPage, expected: string, next: string) =>
  swapDocument(page, { expected: sha(bytes(expected)), next: { name: 'Beach.psd', bytes: bytes(next) } });

test('swapping keeps one tab per round trip, leaves a newer document alone and restores it when opening fails', async () => {
  const trips = tabbedPage('one');
  assert.equal((await swapTo(trips.page, 'one', 'two')).replaced, true);
  assert.equal((await swapTo(trips.page, 'two', 'three')).replaced, true);
  assert.deepEqual(trips.names(), ['three']);

  assert.equal((await swapTo(trips.page, 'two', 'four')).replaced, false);
  assert.deepEqual(trips.names(), ['three']);

  const broken = tabbedPage('one', 'two');
  await assert.rejects(swapTo(broken.page, 'one', 'two'), /could not open/);
  assert.deepEqual(broken.names(), ['one']);
});

test('a swap that opens the result but cannot save it leaves only the previous document open', async () => {
  const stuck = tabbedPage('one', undefined, 'two');
  await assert.rejects(swapTo(stuck.page, 'one', 'two'), /did not save/);
  assert.deepEqual(stuck.names(), ['one']);
});
