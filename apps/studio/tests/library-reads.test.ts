import assert from 'node:assert/strict';
import test from 'node:test';
import { readLibraryPages } from '../src/shared/library-reads.js';

test('reads past the first hundred Library items using the returned cursor', async () => {
  const first = Array.from({ length: 100 }, (_, i) => i);
  const calls: (string | undefined)[] = [];
  const list = await readLibraryPages(async after => {
    calls.push(after);
    return after ? { items: [100] } : { items: first, next: 'last-id' };
  });
  assert.deepEqual(calls, [undefined, 'last-id']);
  assert.deepEqual(list.items, [...first, 100]);
});
