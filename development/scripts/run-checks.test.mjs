import assert from 'node:assert/strict';
import test from 'node:test';
import { runChecks } from './run-checks.mjs';

test('a failed check does not stop the ones after it', () => {
  const ran = [];
  const failed = runChecks(['first', 'second', 'third'], name => { ran.push(name); return name === 'second'; });
  assert.deepEqual(ran, ['first', 'second', 'third']);
  assert.deepEqual(failed, ['first', 'third']);
});
