import assert from 'node:assert/strict';
import test from 'node:test';
import { createUnsavedGuard } from '../src/editor-frame/unsaved.js';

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
