import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId } from '@sanaa/contracts';
import { Drawing, paintDefaultType } from '../src/drawing.js';

test('an image restarts loading when its address changes', () => {
  const view = { width: 10, height: 10, layer: { content: { kind: 'image', assetId: exampleId } } } as never;
  const key = (url: string) => (Drawing({ view, assetUrl: () => url }) as { key: string }).key;
  assert.notEqual(key('/assets/a?v=1'), key('/assets/a?v=2'));
});

test('default text is kerned and keeps the export baseline, one font size down', () => {
  const calls: unknown[] = [];
  const context = { translate: (x: number, y: number) => calls.push([x, y]), setAttr: (...attr: unknown[]) => calls.push(attr) };
  // Konva would put this baseline 12 + 6 down: half of its 24 line box, and half of the rounded ascent less descent.
  const shape = { fontSize: () => 20, measureSize: () => ({ fontBoundingBoxAscent: 16, fontBoundingBoxDescent: 4 }),
    _sceneFunc: () => calls.push('painted') };
  paintDefaultType(context as never, shape as never);
  assert.deepEqual(calls, [[0, 2], ['fontKerning', 'normal'], 'painted']);
});
