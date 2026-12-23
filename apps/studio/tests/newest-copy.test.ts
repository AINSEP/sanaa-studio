import assert from 'node:assert/strict';
import test from 'node:test';
import { newestCopy } from '../src/shared/newest-copy.js';

const copy = (revision: number, id = 'open') => ({ id, revision });

test('a saved copy stands in while the read one is missing or older', () => {
  const saved = copy(2);
  assert.equal(newestCopy('open', undefined, saved), saved);
  assert.equal(newestCopy('open', copy(1), saved), saved);
});

test('a read copy that is as new or newer wins', () => {
  for (const read of [copy(2), copy(3)]) assert.equal(newestCopy('open', read, copy(2)), read);
});

test('a saved copy of something else never stands in', () => {
  const read = copy(1);
  assert.equal(newestCopy('open', read, copy(9, 'other')), read);
  assert.equal(newestCopy('open', undefined, copy(9, 'other')), undefined);
  assert.equal(newestCopy(undefined, undefined, copy(9)), undefined);
});
