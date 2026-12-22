import assert from 'node:assert/strict';
import test from 'node:test';
import { wheelZoom } from '../../../packages/canvas-konva/src/camera.js';

test('wheel steps that arrive between renders all count', () => {
  const size = { width: 438, height: 338 }, pending = {};
  const event = { view: { x: 0.5, y: 0.5, zoom: 1 }, size, board: { width: 400, height: 300 }, point: { x: 219, y: 169 }, delta: -100 };
  wheelZoom(pending, event);
  assert.equal(wheelZoom(pending, event).zoom, Math.exp(0.2) * Math.exp(0.2));
});
