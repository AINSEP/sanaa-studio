import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/shared/api.js';
import { useToolCatalog } from '../src/shared/tool-catalog.js';
import { runHook } from './run-hook.js';

const tool = { id: 'studio.status', description: 'Status', inputSchema: {}, risk: 'read', keywords: [] };
const catalog = (revision: number, id = tool.id) => Response.json({ revision, tools: [{ ...tool, id }] });
const ids = (tools: readonly { id: string }[]) => tools.map(entry => entry.id);

test('a failed tool catalog load is retried without waiting for a new registry revision', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let requests = 0;
  const api = createApi(async () => {
    if (++requests === 1) throw new TypeError('Network reset');
    return catalog(1);
  });
  const hook = runHook(() => useToolCatalog(api, 1));
  await hook.settle();
  assert.deepEqual(hook.current, []);
  context.mock.timers.tick(1000);
  await hook.settle();
  assert.deepEqual(hook.current, [tool]);
  hook.unmount();
});

test('a list read after the tools changed is filed under the revision the server read it at', async () => {
  const replies = [() => catalog(3, 'studio.newer')];
  const api = createApi(async () => replies.shift()?.() ?? new Promise<Response>(() => undefined));
  let revision = 1;
  const hook = runHook(() => useToolCatalog(api, revision));
  await hook.settle();
  assert.deepEqual(ids(hook.current), ['studio.newer']);
  // The page catches up to the server: the list it already holds is that revision's.
  revision = 3;
  hook.rerender();
  assert.deepEqual(ids(hook.current), ['studio.newer']);
  // A revision the list does not belong to shows none of it.
  revision = 4;
  hook.rerender();
  assert.deepEqual(hook.current, []);
  hook.unmount();
});

test('a list older than the page needs is read once more, and the second answer is used even if it is still older', async () => {
  for (const second of [5, 2]) {
    let requests = 0;
    const api = createApi(async () => ++requests === 1 ? catalog(2, 'studio.old') : catalog(second, 'studio.again'));
    const hook = runHook(() => useToolCatalog(api, 5));
    await hook.settle();
    assert.deepEqual(ids(hook.current), ['studio.again']);
    assert.equal(requests, 2);
    hook.unmount();
  }
});
