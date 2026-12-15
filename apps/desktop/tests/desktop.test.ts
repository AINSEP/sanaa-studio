import assert from 'node:assert/strict';
import test from 'node:test';
import { craftEnginePaths } from '@sanaa/contracts';
import { automationSwitches } from '../src/automation.js';
import { proxyStudio, studioUrl } from '../src/proxy.js';
import { serverEnvironment } from '../src/server-child.js';

test('automation is opt-in, binds to loopback and supports an alternate port', () => {
  assert.deepEqual(automationSwitches({ args: [] }), []);
  assert.deepEqual(automationSwitches({ args: ['--enable-sanaa-automation'] }), [['remote-debugging-address', '127.0.0.1'], ['remote-debugging-port', '9222']]);
  assert.equal(automationSwitches({ args: [], customPort: '9333' })[1]?.[1], '9333', 'Desktop can avoid a local conflict.');
  assert.deepEqual(automationSwitches({ args: ['--disable-sanaa-automation'] }), [], 'The off switch omits all debug switches.');
  assert.throws(() => automationSwitches({ args: [], customPort: '-1' }), 'Invalid ports are not accepted.');
});

test('the desktop protocol does not proxy pairing, MCP or cross-site requests', async () => {
  const target = { address: 'http://127.0.0.1:1', cookie: 'not-used' };
  for (const path of ['/mcp', '/api/owner/pair']) {
    assert.equal((await proxyStudio({ ...target, request: new Request('sanaa://studio' + path) })).status, 404);
  }
  const rejected: Record<string, string>[] = [{ 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }, { origin: 'null' }];
  for (const headers of rejected) {
    const request = new Request('sanaa://studio/api/tools/call', { headers });
    assert.equal((await proxyStudio({ ...target, request })).status, 403);
  }
});
test('desktop protocol accepts history routes and refuses other origins', () => {
  assert.equal(studioUrl('sanaa://studio/canvas/cover')?.pathname, '/canvas/cover', 'History paths are supported.');
  assert.equal(studioUrl('sanaa://other/canvas'), undefined, 'Other authorities cannot proxy the server.');
  assert.equal(studioUrl('https://studio/canvas'), undefined, 'External navigation is not allowed.');
});

test('the desktop forwards every Craft engine override to the server it starts', () => {
  const launch = { path: '', data: '/data', studio: '/studio', agent: '/agent' };
  const parent = Object.fromEntries(craftEnginePaths.map(([, variable], index) => [variable, '/engines/' + index]));
  const forwarded = serverEnvironment(launch, parent);
  for (const [, variable] of craftEnginePaths) assert.equal(forwarded[variable], parent[variable], variable);
  for (const [, variable] of craftEnginePaths) delete parent[variable];
  const empty = serverEnvironment(launch, parent);
  for (const [, variable] of craftEnginePaths) assert.equal(variable in empty, false, 'Unset overrides stay absent: ' + variable);
});
