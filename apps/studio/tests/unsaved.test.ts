import assert from 'node:assert/strict';
import test from 'node:test';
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
