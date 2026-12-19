import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPenPath, dragPenHandle, maxPenAnchors, type PenAnchor } from '../engine.js';

const board = { width: 100, height: 100 };

test('corner points make an editable open path with stroke room, even on a horizontal line', () => {
  const path = buildPenPath([{ point: { x: 10, y: 20 } }, { point: { x: 40, y: 20 } }], { ...board, closed: false });
  assert.deepEqual(path, {
    bounds: { x: 0.09, y: 0.19, width: 0.32, height: 0.02 },
    content: { kind: 'path', d: 'M10 20L40 20', viewBox: { x: 9, y: 19, width: 32, height: 2 },
      fill: null, stroke: '#28252b', strokeWidth: 2 },
  });
});

test('dragging reflects the opposite handle and independent edits preserve it', () => {
  const anchor: PenAnchor = { point: { x: 30, y: 40 } };
  const symmetric = dragPenHandle(anchor, { side: 'outgoing', point: { x: 45, y: 35 }, independent: false });
  assert.deepEqual(symmetric, { point: anchor.point, outgoing: { x: 45, y: 35 }, incoming: { x: 15, y: 45 } });
  const independent = dragPenHandle(symmetric, { side: 'incoming', point: { x: 20, y: 60 }, independent: true });
  assert.deepEqual(independent, { point: anchor.point, outgoing: { x: 45, y: 35 }, incoming: { x: 20, y: 60 } });
  assert.deepEqual(anchor, { point: { x: 30, y: 40 } });
});

test('closing uses the last outgoing and first incoming handles on the closing cubic', () => {
  const anchors = [
    { point: { x: 10, y: 10 }, incoming: { x: 5, y: 20 }, outgoing: { x: 15, y: 5 } },
    { point: { x: 40, y: 10 } },
    { point: { x: 30, y: 50 }, outgoing: { x: 10, y: 50 } },
  ];
  assert.equal(buildPenPath(anchors, { ...board, closed: true })?.content.d, 'M10 10C15 5 40 10 40 10L30 50C10 50 5 20 10 10Z');
  assert.equal(buildPenPath(anchors, { ...board, closed: false })?.content.d, 'M10 10C15 5 40 10 40 10L30 50');
});

test('finishing a degenerate or oversized draft does not create a layer', () => {
  const anchor = { point: { x: 10, y: 20 } };
  const finish = (anchors: PenAnchor[]) => buildPenPath(anchors, { ...board, closed: false });
  assert.equal(finish([anchor]), undefined);
  assert.equal(finish([anchor, anchor]), undefined);
  assert.equal(finish(Array.from({ length: maxPenAnchors + 1 }, () => anchor)), undefined);
});
