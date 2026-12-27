import assert from 'node:assert/strict';
import test from 'node:test';
import { textBleed } from '../src/text-bleed.js';

const box = { width: 100, height: 20 };

test('an outline gets room for every line and for letters that reach past the box', () => {
  // At size 10 the first baseline is 10 px down: the path reaches 2 px left of the box, 3 px above it and 22 px below.
  assert.deepEqual(textBleed({ text: 'V', fontSize: 10 }, box, 'M-0.2 -1.3L5 3.2Z'), { x: 2, y: 22 });
  assert.deepEqual(textBleed({ text: 'V', fontSize: 10 }, box, 'M0 -0.7L5 0Z'), { x: 0, y: 0 });
});

test('text without an outline gets room for each line it wraps to, and none when it fits', () => {
  // Three lines of size 10 in a box 20 px high: the last baseline is 34 px down, and tails reach 2.5 px below it.
  assert.deepEqual(textBleed({ text: 'V\nV\nV', fontSize: 10 }, box), { x: 0, y: 17 });
  assert.deepEqual(textBleed({ text: 'V', fontSize: 10 }, box), { x: 0, y: 0 });
  assert.deepEqual(textBleed({ text: '\u0428', fontSize: 10 }, box), { x: 10, y: 0 });
});

test('lines an outline left as text get room with the path', () => {
  // Three lines: the path is on the first, and the third is text whose tails reach 2.5 px below its baseline at 34 px.
  assert.deepEqual(textBleed({ text: 'V\nV\nV', fontSize: 10 }, box, { path: 'M0 -0.7L5 0Z', lines: [{ row: 2, text: 'V' }] }), { x: 0, y: 17 });
});
