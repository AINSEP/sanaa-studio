import assert from 'node:assert/strict';
import test from 'node:test';
import { useCanvasTypography } from '../src/pages/canvas-fonts.js';
import type { Session } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';
import type { Artboard } from '@sanaa/contracts';
import { deferred } from '../../../development/test-support/deferred.js';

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

test('resizing a text box asks for new line breaks and keeps the typeface until they arrive', async () => {
  const fontId = crypto.randomUUID(), layerId = crypto.randomUUID();
  const board = (width: number): Artboard => ({ id: crypto.randomUUID(), name: 'Poster', width: 100, height: 100, layers: [{
    id: layerId, parentId: null, name: 'Copy', bounds: { x: 0, y: 0, width, height: 0.2 }, rotation: 0,
    content: { kind: 'text', text: 'Hello', color: '#000000', fontSize: 10, fontId } }] });
  const asked: unknown[] = [], answers = [deferred<string>(), deferred<string>()];
  const invoke = async (id: string, args: unknown) => {
    if (id !== 'fonts.outline') return { ok: true, value: id === 'fonts.list' ? { items: [] } : null };
    asked.push(args);
    return { ok: true, value: await answers[asked.length - 1]!.promise };
  };
  const session = { api: { invoke }, stamp: 0 } as unknown as Session;
  let shown = board(0.5);
  const page = runHook(() => useCanvasTypography(session, shown));
  answers[0]!.resolve('M0 0Z');
  await page.settle();
  shown = board(0.3);
  page.rerender();
  await page.settle();
  assert.deepEqual(page.current.outlines, { [layerId]: 'M0 0Z' }, 'The old breaks show while the new ones are drawn.');
  answers[1]!.resolve('M1 1Z');
  await page.settle();
  page.unmount();
  assert.deepEqual(page.current.outlines, { [layerId]: 'M1 1Z' });
  assert.deepEqual(asked, [{ id: fontId, text: 'Hello', width: 5 }, { id: fontId, text: 'Hello', width: 3 }]);
});
