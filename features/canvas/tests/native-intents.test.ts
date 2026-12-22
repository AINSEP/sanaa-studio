import assert from 'node:assert/strict';
import test from 'node:test';
import { exampleId, type Artboard, type Layer } from '@sanaa/contracts';
import { createKonvaEngine } from '@sanaa/canvas-konva';
import { canResize, selectedNodes, snapshotPoses, type NodeMap } from '../../../packages/canvas-konva/src/gesture.js';
import { snap } from '../../../packages/canvas-konva/src/snap.js';
import { sketchIntent } from '../../../packages/canvas-sketch/src/gestures.js';
import type { NativeInk } from '../../../packages/canvas-sketch/src/projection.js';

const id = (n: number) => exampleId.slice(0, -1) + n;
const parent: Layer = { id: id(1), parentId: null, name: 'Group', rotation: 90,
  bounds: { x: 0.1, y: 0.1, width: 0.4, height: 0.4 }, content: { kind: 'group' } };
const child: Layer = { id: id(2), parentId: parent.id, name: 'Child', rotation: 0,
  bounds: { x: 0.15, y: 0.2, width: 0.1, height: 0.1 }, content: { kind: 'shape', shape: 'rectangle', color: '#000000' } };
const board: Artboard = { id: id(3), name: 'Artboard', width: 100, height: 100, layers: [parent, child] };

function konvaScene() {
  const engine = createKonvaEngine({ onIntent: () => undefined });
  const scene = engine.render({ artboardId: board.id, document: { id: id(4), name: 'Test', slug: 'test', revision: 0,
    pages: [{ id: id(5), name: 'Page', artboards: [board] }] } });
  const root = scene.layers[0]!;
  const node = { position: () => ({ x: root.center.x + 10, y: root.center.y }), scaleX: () => 1, scaleY: () => 1, rotation: () => 90 };
  const nodes = new Map([[parent.id, node]]) as unknown as NodeMap;
  const snapshots = selectedNodes(scene, { ids: [parent.id, child.id], nodes });
  return { engine, scene, snapshots };
}

test('Konva group drag converts child world positions back to stored artboard coordinates', () => {
  const { scene, snapshots } = konvaScene();
  assert.equal(snapshots.length, 1, 'Selecting a group and its child does not transform the child twice.');
  const poses = snapshotPoses(scene, snapshots);
  assert.equal(poses.length, 2, 'The atomic payload includes all affected document layers.');
  assert.equal(poses[1]?.bounds.x, 0.25, 'The child translates with its rotated parent.');
  assert.equal(poses[1]?.bounds.y, child.bounds.y, 'Parent rotation does not pivot the child on a pure drag.');
});

function dragPoses(layers: Layer[], options: { ids: string[]; by: number }) {
  const engine = createKonvaEngine({ onIntent: () => undefined });
  const scene = engine.render({ artboardId: board.id, document: { id: id(4), name: 'Test', slug: 'test', revision: 0,
    pages: [{ id: id(5), name: 'Page', artboards: [{ ...board, layers }] }] } });
  const nodes = new Map(scene.layers.map(({ layer, center, rotation }) => [layer.id, {
    position: () => ({ x: center.x + options.by, y: center.y }), scaleX: () => 1, scaleY: () => 1, rotation: () => rotation }])) as unknown as NodeMap;
  return snapshotPoses(scene, selectedNodes(scene, { ids: options.ids, nodes })).map(pose => Number(pose.bounds.x.toFixed(6)));
}

test('a Konva drag against the artboard edge keeps the spacing of the selection and of a group', () => {
  const left = { ...child, parentId: null, bounds: { ...child.bounds, x: 0.1 } };
  const right = { ...left, id: id(6), bounds: { ...left.bounds, x: 0.3 } };
  assert.deepEqual(dragPoses([left, right], { ids: [left.id, right.id], by: -20 }), [0, 0.2], 'Both layers stop together at the left edge.');
  assert.deepEqual(dragPoses([left, right], { ids: [left.id, right.id], by: 70 }), [0.7, 0.9], 'Both layers stop together at the right edge.');
  const group = { ...parent, rotation: 0 }, overhang = { ...child, bounds: { ...child.bounds, x: 0.05 } };
  assert.deepEqual(dragPoses([group, overhang], { ids: [group.id], by: -20 }), [0.05, 0], 'A child outside its group stops the whole group.');
});

test('a layer dragged inside two unselected rotated groups moves where it was dropped', () => {
  const outer = { ...parent, rotation: 20 };
  const inner: Layer = { ...parent, id: id(7), parentId: outer.id, rotation: 30 };
  const leaf = { ...child, parentId: inner.id };
  const engine = createKonvaEngine({ onIntent: () => undefined });
  const scene = engine.render({ artboardId: board.id, document: { id: id(4), name: 'Test', slug: 'test', revision: 0,
    pages: [{ id: id(5), name: 'Page', artboards: [{ ...board, layers: [outer, inner, leaf] }] }] } });
  const view = scene.layers[2]!;
  const node = { position: () => ({ x: view.center.x + 10, y: view.center.y }), scaleX: () => 1, scaleY: () => 1, rotation: () => view.rotation };
  const [pose] = snapshotPoses(scene, selectedNodes(scene, { ids: [leaf.id], nodes: new Map([[leaf.id, node]]) as unknown as NodeMap }));
  // Both groups turn 50 degrees together, so a 10px move to the right is stored turned back by 50.
  const turn = -50 * Math.PI / 180;
  assert.equal(pose!.bounds.x.toFixed(6), (leaf.bounds.x + 0.1 * Math.cos(turn)).toFixed(6));
  assert.equal(pose!.bounds.y.toFixed(6), (leaf.bounds.y + 0.1 * Math.sin(turn)).toFixed(6));
});

test('stretching a group unevenly scales a turned child along its own axes', () => {
  const group = { ...parent, rotation: 0 };
  const turned = { ...child, rotation: 90, bounds: { ...child.bounds, width: 0.1, height: 0.2 } };
  const engine = createKonvaEngine({ onIntent: () => undefined });
  const scene = engine.render({ artboardId: board.id, document: { id: id(4), name: 'Test', slug: 'test', revision: 0,
    pages: [{ id: id(5), name: 'Page', artboards: [{ ...board, layers: [group, turned] }] }] } });
  const { center } = scene.layers[0]!;
  const node = { position: () => center, scaleX: () => 1.5, scaleY: () => 1, rotation: () => 0 };
  const poses = snapshotPoses(scene, selectedNodes(scene, { ids: [group.id], nodes: new Map([[group.id, node]]) as unknown as NodeMap }));
  assert.equal(poses[1]!.bounds.width.toFixed(6), '0.100000', 'Its width runs down the board, which did not stretch.');
  assert.equal(poses[1]!.bounds.height.toFixed(6), '0.300000', 'Its height runs across the board.');
  assert.equal(poses[1]!.rotation.toFixed(6), '90.000000');
});

test('Konva guides snap a drag to the artboard center within six screen pixels', () => {
  const { engine, scene, snapshots } = konvaScene();
  const result = snap({ scene: { ...scene, layers: [scene.layers[0]!] }, engine, snapshots, delta: { x: 18, y: 18 }, scale: 1 });
  assert.deepEqual(result.delta, { x: 20, y: 20 }, 'Snap uses the closest candidate on each axis.');
  assert.deepEqual(result.guides, [{ axis: 'x', at: 50 }, { axis: 'y', at: 50 }], 'Preview draws both chosen guides.');
});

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
  const { scene } = konvaScene();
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

test('a resize cannot grow a layer past the artboard', () => {
  const at = (width: number, old = 100) => canResize({ board: { width: 400, height: 300 }, scale: 0.5,
    old: { width: old, height: 50 }, next: { width, height: 50 } });
  assert.equal(at(200), true);
  assert.equal(at(201), false);
  assert.equal(at(240, 250), true, 'An oversized copy can still shrink.');
});
