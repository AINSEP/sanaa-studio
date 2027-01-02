import assert from 'node:assert/strict';
import test from 'node:test';
import { editorCapability, type EditorDocumentPort } from '@sanaa/contracts';
import { perform } from '../src/editor-frame/live.js';
import { createUnsavedGuard } from '../src/editor-frame/unsaved.js';
import { openWork } from '../src/editor-frame/desktop-leave.js';

const warns = (page: EventTarget) => {
  const leaving = new Event('beforeunload', { cancelable: true });
  page.dispatchEvent(leaving);
  return leaving.defaultPrevented;
};

test('leaving warns from an AI edit until the Library has every edited document', () => {
  const page = new EventTarget();
  const guard = createUnsavedGuard(page);
  assert.equal(warns(page), false);
  guard.changed('Beach.psd');
  guard.changed('Beach.psd');
  guard.changed('Poster.psd');
  assert.equal(warns(page), true);
  guard.saved('Beach.psd');
  assert.equal(warns(page), true);
  guard.saved('Poster.psd');
  assert.equal(warns(page), false);
  guard.changed('Beach.psd');
  guard.clear();
  assert.equal(warns(page), false);
});

test('leaving lists named edits and identifies an editor that guards its own hand edits', () => {
  const work = openWork();
  const guard = createUnsavedGuard(new EventTarget());
  guard.changed('Poster.psd');
  guard.changed('Beach.psd');
  work.watch({ label: 'PhotoCraft', names: guard.names, guardsLeaving: () => false, save: async () => false });
  const unwatch = work.watch({ label: 'SoundCraft', names: () => [], guardsLeaving: () => true, save: async () => false });
  assert.deepEqual(work.inspect(), ['PhotoCraft — Poster.psd', 'PhotoCraft — Beach.psd', 'SoundCraft']);
  unwatch();
  assert.deepEqual(work.inspect(), ['PhotoCraft — Poster.psd', 'PhotoCraft — Beach.psd']);
});

test('saving the active document does not authorize leaving with another unsaved document', async () => {
  const work = openWork();
  const guard = createUnsavedGuard(new EventTarget());
  guard.changed('Poster.psd');
  guard.changed('Beach.psd');
  work.watch({ label: 'PhotoCraft', names: guard.names, guardsLeaving: () => false,
    save: async () => { guard.saved('Poster.psd'); return true; } });
  assert.equal(await work.save(), false);
  assert.deepEqual(work.inspect(), ['PhotoCraft — Beach.psd']);
});

/** An editor whose guard stays up whatever is saved, as PhotoCraft's does. */
function guarding(others: () => Promise<boolean>) {
  const work = openWork();
  const saves: string[] = [];
  work.watch({ label: 'PhotoCraft', names: () => [], guardsLeaving: () => true, save: async () => { saves.push('front'); return true; }, others });
  return { work, saves };
}

test('an editor that still guards its page after a save may be left when nothing else is open in it', async () => {
  const { work, saves } = guarding(async () => false);
  assert.equal(await work.save(), true);
  assert.deepEqual(saves, ['front']);
});

test('an editor that still guards its page is not left while another document is open in it, or may be', async () => {
  assert.equal(await guarding(async () => true).work.save(), false);
  assert.equal(await guarding(async () => { throw new Error('The editor did not answer.'); }).work.save(), false);
});

type EditorPage = Parameters<typeof perform>[0];
/** Studio's page over one editor. `dirty` is the editor's own unsaved state, which its Save clears. */
function studioPage(document_: Partial<EditorDocumentPort>, dirty = false) {
  const unsaved = createUnsavedGuard(new EventTarget());
  const state = { dirty };
  const api = { editors: { read: async () => new Uint8Array(), write: async () => undefined } };
  const save = async () => { state.dirty = false; return { name: 'Cube.tcraft', bytes: new Uint8Array() }; };
  const page = { document_: { save, ...document_ }, api, unsaved, guardsLeaving: () => state.dirty } as unknown as EditorPage;
  return { unsaved, state, ask: (capability: string, input: unknown) => perform(page, capability, input) };
}

test('work that a look or a failed save took from the editor stays unsaved until the Library has it', async () => {
  const { unsaved, ask } = studioPage({}, true);
  await ask(editorCapability.save, { reply: 'one' });
  assert.deepEqual(unsaved.names(), ['Cube.tcraft']);
  // Nothing is new in the editor the second time, but the Library still has none of it.
  await ask(editorCapability.save, { reply: 'two' });
  assert.deepEqual(unsaved.names(), ['Cube.tcraft']);
  await ask(editorCapability.saved, { name: 'Cube.tcraft' });
  assert.deepEqual(unsaved.names(), []);
});

test('looking at a document without unsaved work marks nothing', async () => {
  const { unsaved, ask } = studioPage({});
  await ask(editorCapability.save, { reply: 'one' });
  assert.deepEqual(unsaved.names(), []);
});

test('a swap that replaces nothing keeps the work it made the editor save marked as unsaved', async () => {
  const { unsaved, state, ask } = studioPage({
    replace: async () => { state.dirty = false; return { replaced: false, current: { name: 'Cube.tcraft', bytes: new Uint8Array() } }; },
  }, true);
  await ask(editorCapability.replace, { transfer: 'one', name: 'Cube.tcraft', expected: 'a'.repeat(64), reply: 'two' });
  assert.deepEqual(unsaved.names(), ['Cube.tcraft']);
});

test('saving one document keeps the edits in another one marked as unsaved', async () => {
  const saved = { name: 'Poster.figcraft' };
  const two = studioPage({ filed: () => 'poster', others: async () => true });
  two.unsaved.edited('poster');
  two.unsaved.edited('card');
  await two.ask(editorCapability.saved, saved);
  assert.deepEqual(two.unsaved.names(), ['']);
  // The other one was closed without saving it.
  const one = studioPage({ filed: () => 'poster', others: async () => false });
  one.unsaved.edited('poster');
  one.unsaved.edited('card');
  await one.ask(editorCapability.saved, saved);
  assert.deepEqual(one.unsaved.names(), []);
});

test('when an editor does not say whose the edits are, saving clears them only if one document is open', async () => {
  for (const [others, left] of [[true, ['']], [false, []]] as const) {
    const { unsaved, ask } = studioPage({ filed: () => undefined, others: async () => others });
    unsaved.edited();
    await ask(editorCapability.saved, { name: 'Mag.designcraft' });
    assert.deepEqual(unsaved.names(), left);
  }
});
