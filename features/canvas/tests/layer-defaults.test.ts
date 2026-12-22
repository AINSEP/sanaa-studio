import assert from 'node:assert/strict';
import test from 'node:test';
import type { Layer } from '@sanaa/contracts';
import { canvasLayerColors, fitImageBounds, newLayerBounds } from '../engine.js';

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

test('an added picture keeps its proportions inside its box', () => {
  const box = newLayerBounds([], 'image', null);
  const artboard = { width: 1280, height: 720 };
  for (const image of [{ width: 1200, height: 800 }, { width: 400, height: 1200 }]) {
    const fitted = fitImageBounds(box, { image, artboard });
    const drawn = (fitted.width * artboard.width) / (fitted.height * artboard.height);
    assert.ok(Math.abs(drawn - image.width / image.height) < 1e-9);
    assert.ok(fitted.x >= box.x - 1e-9 && fitted.x + fitted.width <= box.x + box.width + 1e-9);
    assert.ok(fitted.y >= box.y - 1e-9 && fitted.y + fitted.height <= box.y + box.height + 1e-9);
  }
  assert.deepEqual(fitImageBounds(box, { image: {}, artboard }), box);
});
