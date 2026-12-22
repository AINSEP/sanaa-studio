import assert from 'node:assert/strict';
import test from 'node:test';
import { claimStudio } from '../src/single-instance.js';

function fakeApp(first: boolean) {
  const listeners: (() => void)[] = [];
  const calls: string[] = [];
  const app = {
    requestSingleInstanceLock: () => first,
    quit: () => { calls.push('quit'); },
    on: (_event: 'second-instance', listener: () => void) => listeners.push(listener),
  };
  return { app, calls, launchAgain: () => listeners.forEach(listener => listener()) };
}

test('opening Studio again restores and focuses the running window', () => {
  const { app, calls, launchAgain } = fakeApp(true);
  const window = { isMinimized: () => true, restore: () => { calls.push('restore'); },
    show: () => { calls.push('show'); }, focus: () => { calls.push('focus'); } };
  assert.equal(claimStudio(app, () => window), true);
  launchAgain();
  assert.deepEqual(calls, ['restore', 'show', 'focus']);
});

test('a second copy of Studio quits', () => {
  const { app, calls } = fakeApp(false);
  assert.equal(claimStudio(app, () => undefined), false);
  assert.deepEqual(calls, ['quit']);
});
