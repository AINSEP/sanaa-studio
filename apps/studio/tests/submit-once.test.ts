import assert from 'node:assert/strict';
import test from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { useSubmit } from '../src/shared/controls.js';
import { runHook } from './run-hook.js';

const form = (preset: string) => {
  const data = new FormData();
  data.set('preset', preset);
  return data;
};

test('submitting Render again before the first is accepted starts one render', async () => {
  const started: string[] = [];
  const accepted = deferred<void>();
  const hook = runHook(() => useSubmit(async data => { started.push(String(data.get('preset'))); await accepted.promise; }, true));
  hook.current(form('vertical-1080p'));
  hook.rerender();
  hook.current(form('vertical-1080p'));
  // Another preset is another render.
  hook.current(form('landscape-1080p'));
  assert.deepEqual(started, ['vertical-1080p', 'landscape-1080p']);
  accepted.resolve();
  await hook.settle();
  hook.current(form('vertical-1080p'));
  assert.equal(started.length, 3);
  hook.unmount();
});

test('a form that may be sent twice still is', () => {
  let sent = 0;
  const hook = runHook(() => useSubmit(() => { sent += 1; return new Promise(() => undefined); }));
  hook.current(form('a'));
  hook.current(form('a'));
  assert.equal(sent, 2);
  hook.unmount();
});
