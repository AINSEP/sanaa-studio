import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { createStudioTab } from '../src/shared/studio-tab.js';

function browser() {
  let visible = true;
  let focused = false;
  const document = Object.assign(new EventTarget(), { hasFocus: () => focused });
  Object.defineProperty(document, 'visibilityState', { get: () => visible ? 'visible' : 'hidden' });
  const requests: { options: LockOptions; end: ReturnType<typeof deferred<void>>; grant(): Promise<unknown> }[] = [];
  const locks = {
    request(_name: string, options: LockOptions, held: () => Promise<unknown>) {
      assert.ok(!(options.signal && options.steal));
      const end = deferred<void>();
      requests.push({ options, end, grant: held });
      return end.promise;
    },
  };
  const window = Object.assign(new EventTarget(), { document, navigator: { locks } });
  return {
    window: window as unknown as Window, requests,
    focusFrame() { focused = true; },
    focus() { focused = true; window.dispatchEvent(new Event('focus')); },
    hide() { visible = false; focused = false; document.dispatchEvent(new Event('visibilitychange')); },
    show() { visible = true; document.dispatchEvent(new Event('visibilitychange')); },
  };
}

test('a visible Studio window queues, steals on focus, and rejoins after losing the lock', async () => {
  const tab = browser();
  const studio = createStudioTab(tab.window);
  const reported: boolean[] = [];
  studio.subscribe(() => reported.push(studio.inUse()));
  const waiting = tab.requests[0]!;
  assert.equal(studio.inUse(), false);
  assert.ok(waiting.options.signal);
  tab.focus();
  assert.equal(waiting.options.signal.aborted, true);
  const stolen = tab.requests[1]!;
  assert.equal(stolen.options.steal, true);
  const held = stolen.grant();
  assert.equal(studio.inUse(), true);
  tab.focus();
  tab.window.dispatchEvent(new Event('blur'));
  assert.equal(tab.requests.length, 2);
  assert.equal(studio.inUse(), true);

  stolen.end.reject(new DOMException('Lock stolen', 'AbortError'));
  await setImmediate();
  await held;
  assert.deepEqual(reported, [true, true, false]);
  const queued = tab.requests[2]!;
  assert.ok(queued.options.signal);
  const tookOver = queued.grant();
  assert.deepEqual(reported, [true, true, false, true]);
  tab.window.dispatchEvent(new Event('pagehide'));
  await tookOver;
  assert.equal(studio.inUse(), false);
  tab.window.dispatchEvent(new Event('pageshow'));
  assert.equal(tab.requests.length, 4);
});

test('a hidden Studio window cancels its wait and joins the queue when visible again', () => {
  const tab = browser();
  const studio = createStudioTab(tab.window);
  tab.hide();
  assert.equal(tab.requests[0]?.options.signal?.aborted, true);
  assert.equal(studio.inUse(), false);
  tab.show();
  assert.ok(tab.requests[1]?.options.signal);
});

test('a Studio window focused through its editor frame takes over without a focus event', async () => {
  const tab = browser();
  const studio = createStudioTab(tab.window);
  studio.claim();
  assert.equal(tab.requests.length, 1);
  tab.focusFrame();
  studio.claim();
  const stolen = tab.requests[1]!;
  assert.equal(stolen.options.steal, true);
  const held = stolen.grant();
  assert.equal(studio.inUse(), true);
  studio.claim();
  assert.equal(tab.requests.length, 2);
  tab.window.dispatchEvent(new Event('pagehide'));
  await held;
});
