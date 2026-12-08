import assert from 'node:assert/strict';
import test from 'node:test';
import { automationSwitches } from '../src/automation.js';
import { studioUrl } from '../src/proxy.js';

test('automation listens only on loopback by default, supports a port and can be off', () => {
  assert.deepEqual(automationSwitches({ args: [] }), [['remote-debugging-address', '127.0.0.1'], ['remote-debugging-port', '9222']], 'Debugging binds to local access by default.');
  assert.equal(automationSwitches({ args: [], customPort: '9333' })[1]?.[1], '9333', 'Desktop can avoid a local conflict.');
  assert.deepEqual(automationSwitches({ args: ['--disable-sanaa-automation'] }), [], 'The off switch omits all debug switches.');
  assert.throws(() => automationSwitches({ args: [], customPort: '-1' }), 'Invalid ports are not accepted.');
});
test('desktop protocol accepts history routes and refuses other origins', () => {
  assert.equal(studioUrl('sanaa://studio/canvas/cover')?.pathname, '/canvas/cover', 'History paths are supported.');
  assert.equal(studioUrl('sanaa://other/canvas'), undefined, 'Other authorities cannot proxy the server.');
  assert.equal(studioUrl('https://studio/canvas'), undefined, 'External navigation is not allowed.');
});
