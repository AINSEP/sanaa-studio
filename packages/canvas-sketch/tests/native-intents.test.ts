import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, type Artboard, type Layer } from '@sanaa/contracts';
import { sketchIntent } from '../src/gestures.js';
import { createSketchEngine } from '../src/index.js';
import type { NativeInk } from '../src/projection.js';

const id = (n: number) => exampleId.slice(0, -1) + n;
const parent: Layer = { id: id(1), parentId: null, name: 'Group', rotation: 90,
  bounds: { x: 0.1, y: 0.1, width: 0.4, height: 0.4 }, content: { kind: 'group' } };
const child: Layer = { id: id(2), parentId: parent.id, name: 'Child', rotation: 0,
  bounds: { x: 0.15, y: 0.2, width: 0.1, height: 0.1 }, content: { kind: 'shape', shape: 'rectangle', color: '#000000' } };
const board: Artboard = { id: id(3), name: 'Artboard', width: 100, height: 100, layers: [parent, child] };

function sketchScene() {
  return createSketchEngine({ onIntent: () => undefined }).render({ artboardId: board.id,
    document: { id: id(4), name: 'Test', slug: 'test', revision: 0, pages: [{ id: id(5), name: 'Page', artboards: [board] }] } });
}

test('Excalidraw native freehand events translate to stable, normalized document intents', () => {
  const stroke = { id: 'vendor-id', type: 'freedraw', isDeleted: false, x: 10, y: 20, width: 30, height: 20, angle: 0,
    points: [[0, 0], [30, 20]] } as unknown as NativeInk;
  const intent = (base: NativeInk[], actual: NativeInk[]) => sketchIntent({ base, actual, board, layers: [], newId: () => id(6) });
  assert.deepEqual(intent([], [stroke]), { kind: 'ink', remove: [], strokes: [{ id: id(6), rotation: 0,
    bounds: { x: 0.1, y: 0.2, width: 0.3, height: 0.2 }, points: [[0, 0], [1, 1]] }] }, 'Native IDs do not leak into new layers.');
  const stored = { ...stroke, id: id(6) };
  assert.deepEqual(intent([stored], [{ ...stored, x: 20 }]), { kind: 'move',
    poses: [{ id: id(6), bounds: { x: 0.2, y: 0.2, width: 0.3, height: 0.2 }, rotation: 0 }] }, 'The move preserves the stored ID.');
  assert.deepEqual(intent([stored], [{ ...stored, isDeleted: true }]), { kind: 'ink', strokes: [], remove: [id(6)] }, 'The eraser submits the stable layer ID.');
});

test('moving or resizing ink inside a rotated group stores its place and size without the group rotation', () => {
  const scene = sketchScene();
  // The group turns the child about (30, 30): its stored center (20, 25) is drawn at (35, 20).
  const base = { id: child.id, type: 'freedraw', isDeleted: false, x: 30, y: 15, width: 10, height: 10, angle: Math.PI / 2,
    points: [[0, 0], [10, 10]] } as unknown as NativeInk;
  const edit = (change: object) => {
    const intent = sketchIntent({ base: [base], actual: [{ ...base, ...change } as NativeInk], board, layers: scene.layers, newId: () => id(6) });
    assert.ok(intent && 'poses' in intent);
    const { bounds, rotation } = intent.poses[0]!;
    return { kind: intent.kind, rotation, bounds: Object.values(bounds).map(value => Number(value.toFixed(6))) };
  };
  assert.deepEqual(edit({ x: 40 }), { kind: 'move', rotation: 0, bounds: [0.15, 0.1, 0.1, 0.1] }, 'Ten pixels right is ten pixels up inside the group.');
  assert.deepEqual(edit({ width: 20, points: [[0, 0], [20, 10]] }), { kind: 'resize', rotation: 0, bounds: [0.1, 0.15, 0.2, 0.1] });
});

test('sketch strokes moved together keep their spacing at the artboard edge', () => {
  const near = { id: id(1), type: 'freedraw', isDeleted: false, x: 10, y: 10, width: 10, height: 10, angle: 0,
    points: [[0, 0], [10, 10]] } as unknown as NativeInk;
  const far = { ...near, id: id(2), x: 30 };
  const intent = sketchIntent({ base: [near, far], actual: [{ ...near, x: -10 }, { ...far, x: 10 }], board, layers: [], newId: () => id(6) });
  assert.ok(intent && 'poses' in intent);
  assert.deepEqual(intent.poses.map(pose => Number(pose.bounds.x.toFixed(6))), [0, 0.2]);
});
