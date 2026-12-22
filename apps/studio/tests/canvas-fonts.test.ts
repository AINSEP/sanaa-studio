import assert from 'node:assert/strict';
import test from 'node:test';
import { useCanvasTypography } from '../src/pages/canvas-fonts.js';
import type { Session } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

test('an open canvas reads its fonts and brand once, not on every render', async () => {
  const calls: string[] = [];
  const invoke = async (id: string) => {
    calls.push(id);
    return { ok: true, value: id === 'fonts.list' ? { items: [] } : null };
  };
  const session = { api: { invoke }, stamp: 0 } as unknown as Session;
  const page = runHook(() => useCanvasTypography(session));
  for (let turn = 0; turn < 5; turn++) await page.settle();
  page.unmount();
  assert.deepEqual(calls.sort(), ['brand.get', 'fonts.list']);
});
