import assert from 'node:assert/strict';
import test from 'node:test';
import { oneAtATime } from '../src/shared/one-at-a-time.js';

test('a poll tick is skipped until the last request has ended, even a failed one', async () => {
  const pending: { resolve(): void; reject(error: Error): void }[] = [];
  const poll = oneAtATime(() => new Promise<void>((resolve, reject) => { pending.push({ resolve, reject }); }));
  const first = poll();
  await poll();
  assert.equal(pending.length, 1);
  pending[0]!.reject(new Error('Network reset'));
  await assert.rejects(first, /Network reset/);
  const second = poll();
  assert.equal(pending.length, 2);
  pending[1]!.resolve();
  await second;
});
