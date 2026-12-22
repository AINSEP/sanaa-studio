import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { openBrowser } from '../src/http/open-browser.js';

function opener() {
  return Object.assign(new EventEmitter(), { unrefs: 0, unref() { this.unrefs++; } });
}

test('a browser opener that keeps running is left running and is not reported as failed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const written = t.mock.method(process.stderr, 'write', () => true);
  const child = opener();
  const requests: unknown[] = [];
  openBrowser('http://127.0.0.1:1/', { platform: 'linux', launch: async request => { requests.push(request); return child; } });
  await setImmediate();
  t.mock.timers.tick(60_000);
  // No deadline or abort signal travels with the launch, and the server does not wait for the opener.
  assert.deepEqual(requests, [{ command: 'xdg-open', args: ['http://127.0.0.1:1/'] }]);
  assert.equal(child.unrefs, 1);
  assert.equal(written.mock.callCount(), 0);
  child.emit('exit', 0);
  assert.equal(written.mock.callCount(), 0);
});

test('an opener that fails to start or exits with an error is reported', async t => {
  const written = t.mock.method(process.stderr, 'write', () => true);
  const child = opener();
  openBrowser('http://127.0.0.1:1/', { launch: async () => child });
  openBrowser('http://127.0.0.1:1/', { launch: async () => { throw new Error('no opener'); } });
  await setImmediate();
  child.emit('exit', 3);
  const messages = written.mock.calls.map(call => String(call.arguments[0])).filter(line => line.startsWith('Could not open a browser.'));
  assert.equal(messages.length, 2);
});
