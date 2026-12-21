import assert from 'node:assert/strict';
import test from 'node:test';
import { useLocalAccess } from '../src/pages/LocalAccess.js';
import { createApi } from '../src/shared/api.js';
import { runHook } from './run-hook.js';

const status = { localAccess: 'locked', canManage: true };

test('one failed poll keeps the last local access status', async context => {
  context.mock.timers.enable({ apis: ['setInterval'] });
  let requests = 0;
  const api = createApi(async () => {
    if (++requests > 1) throw new TypeError('Network reset');
    return Response.json(status);
  });
  const hook = runHook(() => useLocalAccess({ api, stamp: 0 }));
  await hook.settle();
  assert.deepEqual(hook.current, status);
  context.mock.timers.tick(2000);
  await hook.settle();
  assert.equal(requests, 2);
  assert.deepEqual(hook.current, status);
  hook.unmount();
});
