import assert from 'node:assert/strict';
import test from 'node:test';
import { lookUp, unread } from '../src/approval-subject.js';

test('a read that fails gives nothing', async () => {
  assert.equal(await lookUp(() => 'found'), 'found');
  assert.equal(await lookUp(() => { throw new Error('gone'); }), undefined);
  assert.equal(await lookUp(async () => { throw new Error('gone'); }), undefined);
  assert.deepEqual(unread('Delete {id}?', 'one'), { sentence: 'Delete {id}?', values: { id: 'one' }, covers: [] });
});

test('a read that never finishes does not hold up the card', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const found = lookUp(() => new Promise<string>(() => {}));
  context.mock.timers.tick(2000);
  assert.equal(await found, undefined);
});
