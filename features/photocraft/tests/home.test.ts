import assert from 'node:assert/strict';
import test from 'node:test';
import { readPlace } from '../ui/document/home.js';

const column = (...greys: number[]) => greys.flatMap(grey => [grey, grey, grey, 255]);

test('a flat left edge is Home, which leaves the chat its own place; bars and tools mean a column to cover', () => {
  assert.equal(readPlace(column(40, 40, 40)), 'beside');
  assert.equal(readPlace(column(50, 30, 50)), 'over');
});

test('the dithered flat grey of a light Home is still Home, and a light divider still means a picture', () => {
  assert.equal(readPlace(column(214, 213, 214, 214)), 'beside');
  assert.equal(readPlace(column(240, 214, 240)), 'over');
});

test('a canvas that has not drawn says nothing', () => {
  assert.equal(readPlace([0, 0, 0, 0, 0, 0, 0, 0]), undefined);
  assert.equal(readPlace([40, 40, 40, 255, 0, 0, 0, 0]), undefined);
  assert.equal(readPlace([]), undefined);
});
