import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Artboard } from '@sanaa/contracts';
import { createSharpRenderer } from '../src/adapters/canvas/renderer.js';

// Nine characters of path data for every line, against a budget that holds two such lines.
const path = 'M0 0L1 1Z';
const renderer = createSharpRenderer({
  file: async () => assert.fail('These artboards have no pictures.'),
  outline: async () => path,
  line: async () => path,
  textBudget: 20,
});

function board(lines: { text: string; fontId?: string }[]): Artboard {
  return { id: randomUUID(), name: 'Board', width: 200, height: 200, layers: lines.map(({ text, fontId }) => ({
    id: randomUUID(), name: text, parentId: null, bounds: { x: 0, y: 0, width: 1, height: 0.2 }, rotation: 0,
    content: { kind: 'text', text, color: '#000000', fontSize: 20, fontId },
  })) };
}
const paths = (svg: string) => svg.match(/<path /g)?.length ?? 0;

test('default text past the budget stays as text and leaves the chosen typefaces their room', async () => {
  const fontId = randomUUID();
  const svg = await renderer.svg(board([
    { text: 'one' }, { text: 'two' }, { text: 'three' }, { text: 'four', fontId }, { text: 'five', fontId }, { text: 'six' },
  ]));
  assert.equal(paths(svg), 4, 'Two default lines and both chosen lines are outlined.');
  assert.match(svg, />three<\/text>/);
  assert.match(svg, />six<\/text>/);
});

test('text in a chosen typeface past the budget is still refused', async () => {
  const fontId = randomUUID();
  const lines = ['one', 'two', 'three'].map(text => ({ text, fontId }));
  await assert.rejects(renderer.svg(board(lines)), { code: 'busy' });
});
