import assert from 'node:assert/strict';
import { exampleId, type CanvasDocument, type Layer } from '@sanaa/contracts';
import type { CanvasEngine, CanvasIntent } from '../src/ports.js';

const id = (n: number) => exampleId.slice(0, -1) + n;
const first: Layer = { id: id(1), parentId: null, name: 'Rectangle', bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
  rotation: 0, content: { kind: 'shape', shape: 'rectangle', color: '#ffffff' } };
const second: Layer = { ...first, id: id(2), name: 'Ellipse', bounds: { x: 0.2, y: 0.2, width: 0.4, height: 0.4 },
  content: { kind: 'shape', shape: 'ellipse', color: '#000000' } };
const fixture: CanvasDocument = { id: id(3), slug: 'test', name: 'Test', revision: 0, pages: [{
  id: id(4), name: 'Page', artboards: [{ id: id(5), name: 'Artboard', width: 200, height: 100, layers: [first, second] }],
}] };

export async function runEngineContract(create: (required: { onIntent(intent: CanvasIntent): void }) => CanvasEngine) {
  const seen: CanvasIntent[] = [];
  const engine = create({ onIntent: intent => { seen.push(intent); } });
  const document = structuredClone(fixture);
  const scene = engine.render({ document, artboardId: id(5) });
  assert.equal(scene.documentId, fixture.id, 'Render keeps the source document ID.');
  assert.deepEqual(scene.layers.map(({ layer }) => layer.id), [first.id, second.id], 'Paint order follows the source.');
  assert.equal(engine.hitTest({ x: 60, y: 35 }), second.id, 'Hit-testing finds the frontmost shape.');
  assert.equal(engine.hitTest({ x: 42, y: 21 }), first.id, 'The unpainted corner of an ellipse does not intercept a hit.');
  assert.equal(engine.hitTest({ x: 0, y: 0 }), undefined, 'Empty space has no layer ID.');
  assert.deepEqual(engine.bounds(second.id), { x: 40, y: 20, width: 80, height: 40 }, 'Bounds use artboard pixels.');
  for (const item of [first, second]) assert.equal(engine.layerId(engine.nodeId(item.id)!), item.id, 'Renderer IDs round-trip to layer IDs.');
  assert.equal(engine.nodeId(id(9)), undefined, 'Unknown document IDs have no renderer node.');
  const intents: CanvasIntent[] = [
    { kind: 'select', ids: [first.id, second.id] },
    { kind: 'move', poses: [{ ...first, bounds: { ...first.bounds, x: 0.2 } }].map(({ id, bounds, rotation }) => ({ id, bounds, rotation })) },
    { kind: 'resize', poses: [{ id: first.id, bounds: second.bounds, rotation: 0 }] },
    { kind: 'rotate', poses: [{ id: second.id, bounds: second.bounds, rotation: 45 }] },
    { kind: 'viewport', viewport: { x: 0.1, y: 0, zoom: 2 } },
  ];
  for (const intent of intents) assert.equal(await engine.gesture(intent), true, 'A valid gesture is forwarded.');
  assert.equal(await engine.gesture({ kind: 'select', ids: [id(9)] }), false, 'Unknown renderer IDs cannot enter the host write path.');
  assert.deepEqual(seen, intents, 'Finished gestures emit data and leave writes to the host.');
  assert.deepEqual(document, fixture, 'No renderer gesture modifies the source document.');
  const board = document.pages[0]!.artboards[0]!;
  board.layers = [{ ...second, rotation: 90 }];
  engine.render({ document, artboardId: board.id });
  assert.equal(engine.nodeId(first.id), undefined, 'Removed layers do not survive a new render.');
  assert.ok(Math.abs(engine.bounds(second.id)!.width - 40) < 1e-9, 'Bounds incorporate rotation.');
}
