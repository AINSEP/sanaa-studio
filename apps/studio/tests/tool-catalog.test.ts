import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';
import { useToolCatalog } from '../src/shared/tool-catalog.js';
import { runHook } from './run-hook.js';

test('a failed tool catalog load is retried without waiting for a new registry revision', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const tool = { id: 'studio.status', description: 'Status', inputSchema: {}, risk: 'read', keywords: [] };
  let requests = 0;
  const api = createApi(async () => {
    if (++requests === 1) throw new TypeError('Network reset');
    return Response.json([tool]);
  });
  const hook = runHook(() => useToolCatalog(api, 1));
  await hook.settle();
  assert.deepEqual(hook.current, []);
  context.mock.timers.tick(1000);
  await hook.settle();
  assert.deepEqual(hook.current, [tool]);
  hook.unmount();
});
