import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, type Artboard } from '@sanaa/contracts';
import type { CanvasIntent } from '../engine.js';
import { createSketchSync } from '../../../packages/canvas-sketch/src/sync.js';
import type { NativeInk } from '../../../packages/canvas-sketch/src/projection.js';

const id = (n: number) => exampleId.slice(0, -1) + n;
const board: Artboard = { id: id(9), name: 'Artboard', width: 100, height: 100, layers: [] };
const ink = (name: string, x: number) => ({ id: name, type: 'freedraw', isDeleted: false, x, y: 10, width: 10, height: 10, angle: 0,
  points: [[0, 0], [10, 10]] }) as unknown as NativeInk;

/** A stand-in for the native scene, with saves that finish when the test says so. */
function sketch() {
  const scene = { elements: [] as NativeInk[], editing: false };
  const sent: { intent: CanvasIntent; finish(ok: boolean): void; fail(error: Error): void }[] = [];
  let next = 1;
  const sync = createSketchSync({
    scene: { read: () => scene.elements, write: elements => { scene.elements = [...elements] as NativeInk[]; }, editing: () => scene.editing },
    frame: () => ({ documentId: id(8), board, layers: [] }), newId: () => id(next++),
    send: intent => new Promise((finish, fail) => { sent.push({ intent, finish, fail }); }),
  });
  const settle = () => new Promise<void>(resolve => { setImmediate(resolve); });
  return { scene, sync, sent, settle, ids: () => scene.elements.map(el => el.id),
    strokes: () => sent.map(({ intent }) => intent.kind === 'ink' ? intent.strokes.map(stroke => [stroke.id, stroke.bounds.x]) : intent.kind),
    draw(stroke: NativeInk) { scene.elements.push(stroke); sync.release(); void sync.commit(); } };
}

test('a stroke drawn while the previous one is saving stays on the canvas and is saved next', async () => {
  const { sync, sent, settle, ids, strokes, draw } = sketch();
  sync.project([]);
  draw(ink('first', 10));
  draw(ink('second', 30));
  assert.deepEqual(strokes(), [[[id(1), 0.1]]], 'One save runs at a time.');
  sent[0]!.finish(true);
  await settle();
  sync.project([ink(id(1), 10)]);
  assert.deepEqual(ids(), ['first', 'second'], 'The new document does not wipe the stroke that is not saved yet.');
  assert.deepEqual(strokes(), [[[id(1), 0.1]], [[id(2), 0.3]]], 'The second stroke is saved once, without the first.');
  sent[1]!.finish(true);
  await settle();
  sync.project([ink(id(1), 10), ink(id(2), 30)]);
  assert.deepEqual(ids(), [id(1), id(2)]);
  sync.project([ink(id(1), 10)]);
  assert.deepEqual(ids(), [id(1)], 'An undone stroke does not come back.');
  assert.equal(sent.length, 2);
});

test('a save that fails drops only its own stroke and does not block later ones', async () => {
  const { sync, sent, settle, ids, strokes, draw } = sketch();
  sync.project([]);
  draw(ink('first', 10));
  draw(ink('second', 30));
  sent[0]!.fail(new Error('Connection lost.'));
  await settle();
  assert.deepEqual(ids(), ['second']);
  assert.deepEqual(strokes()[1], [[id(2), 0.3]], 'The later stroke is sent as soon as the failed save ends.');
});

test('new document content waits for the stroke under the pointer', () => {
  const { scene, sync, ids, sent } = sketch();
  sync.project([]);
  scene.elements.push(ink('unfinished', 10));
  scene.editing = true;
  sync.project([ink(id(5), 50)]);
  assert.deepEqual(ids(), ['unfinished']);
  assert.equal(sent.length, 0, 'A half-drawn stroke is not saved.');
  scene.editing = false;
  sync.release();
  void sync.commit();
  assert.equal(sent.length, 1);
});

test('ink dragged in place is saved even though Excalidraw changes the element it was given', () => {
  const { scene, sync, sent } = sketch();
  sync.project([ink(id(5), 50)]);
  Object.assign(scene.elements[0]!, { x: 60 });
  sync.release();
  void sync.commit();
  assert.deepEqual(sent[0]?.intent, { kind: 'move', poses: [{ id: id(5), rotation: 0, bounds: { x: 0.6, y: 0.1, width: 0.1, height: 0.1 } }] });
});

test('a stroke drawn off the artboard is removed because nothing can save it', () => {
  const { sync, sent, ids, draw } = sketch();
  sync.project([]);
  draw(ink('outside', 500));
  assert.equal(sent.length, 0);
  assert.deepEqual(ids(), []);
});
