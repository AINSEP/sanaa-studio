import assert from 'node:assert/strict';
import test from 'node:test';
import type { Project } from '@sanaa/contracts';
import { useCaptionJob } from '../src/pages/ProjectCaptionGeneration.js';
import { createApi } from '../src/shared/api.js';
import { useTools } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

test('caption status rechecks once per focus and stops when the page unmounts', async context => {
  const target = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target, writable: true });
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  let reads = 0;
  const api = createApi(async () => Response.json({ ok: true, value: { available: ++reads > 1 } }));
  const project = { id: '10000000-0000-4000-8000-000000000001' } as Project;
  const hook = runHook(() => useCaptionJob(project, useTools(api), []));
  try {
    await hook.settle();
    assert.equal(hook.current.status?.available, false);
    hook.rerender();
    await hook.settle();
    assert.equal(reads, 1);
    target.dispatchEvent(new Event('focus'));
    await hook.settle();
    assert.equal(hook.current.status?.available, true);
    assert.equal(reads, 2);
  } finally { hook.unmount(); await hook.settle(); }
  target.dispatchEvent(new Event('focus'));
  await hook.settle();
  assert.equal(reads, 2);
});
