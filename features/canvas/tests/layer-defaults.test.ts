import assert from 'node:assert/strict';
import test from 'node:test';
import type { Layer } from '@sanaa/contracts';
import { canvasLayerColors, newLayerBounds } from '../engine.js';

test('new text uses free space rather than reading as selected text over a new shape', () => {
  const shape: Layer = {
    id: '00000000-0000-4000-8000-000000000001', parentId: null, name: 'Shape', rotation: 0,
    bounds: newLayerBounds([], 'shape', null),
    content: { kind: 'shape', shape: 'rectangle', color: canvasLayerColors.shape },
  };
  const text = newLayerBounds([shape], 'text', null);
  assert.ok(text.x >= shape.bounds.x + shape.bounds.width);
  assert.equal(newLayerBounds([{ ...shape, hidden: true }], 'text', null).x, shape.bounds.x);
  assert.equal(newLayerBounds([shape], 'text', shape.id).x, shape.bounds.x);
});
