import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId } from '@sanaa/contracts';
import { Drawing } from '../../../packages/canvas-konva/src/drawing.js';

test('an image restarts loading when its address changes', () => {
  const view = { width: 10, height: 10, layer: { content: { kind: 'image', assetId: exampleId } } } as never;
  const key = (url: string) => (Drawing({ view, assetUrl: () => url }) as { key: string }).key;
  assert.notEqual(key('/assets/a?v=1'), key('/assets/a?v=2'));
});
