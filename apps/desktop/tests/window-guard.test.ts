import assert from 'node:assert/strict';
import test from 'node:test';
import { guardWindow } from '../src/window-guard.js';

type Listener = (event: { preventDefault(): void }, url: string) => void;
function fakeContents() {
  const listeners = new Map<string, Listener>();
  let popup: ((details: { url: string }) => { action: string }) | undefined;
  const contents = {
    setWindowOpenHandler: (handler: typeof popup) => { popup = handler; },
    on: (event: string, listener: Listener) => listeners.set(event, listener),
  };
  const navigate = (url: string) => {
    let prevented = false;
    listeners.get('will-navigate')!({ preventDefault: () => { prevented = true; } }, url);
    return prevented;
  };
  return { contents, navigate, popup: (url: string) => popup!({ url }).action };
}

test('web links open in the browser while Studio pages stay in the window', () => {
  const { contents, navigate, popup } = fakeContents();
  const opened: string[] = [];
  guardWindow(contents as unknown as Parameters<typeof guardWindow>[0], url => { opened.push(url); });
  assert.equal(navigate('sanaa://studio/library'), false);
  assert.equal(navigate('https://example.com/a'), true);
  assert.equal(popup('https://example.com/b'), 'deny');
  assert.deepEqual(opened, ['https://example.com/a', 'https://example.com/b']);
  assert.equal(navigate('file:///etc/hosts'), true);
  assert.equal(popup('smb://example.com/share'), 'deny');
  assert.equal(opened.length, 2);
});
