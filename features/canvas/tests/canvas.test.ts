import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Asset, Layer } from '@sanaa/contracts';
import { bindCanvas, migrations } from '../index.js';
import { createCanvasRepo } from '../src/adapters/sql/repo.js';
import { renderSvg } from '../src/svg.js';
import { canvasTestDeps, createMemoryCanvas, runCanvasContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';
import type { CanvasRenderer } from '../src/ports.js';

test('canvas memory repository satisfies the document contract', () => runCanvasContract(createMemoryCanvas()));
test('canvas SQL repository satisfies the document contract', async () => {
  const db = await testDatabase(migrations);
  try { await runCanvasContract(createCanvasRepo(db.port)); }
  finally { db.close(); }
});

test('SVG export paints the artboard once per result ID and leaves hidden layers out', async () => {
  const deps = canvasTestDeps(createMemoryCanvas());
  const saved = new Map<string, Asset>();
  const painted: string[] = [];
  const renderer: CanvasRenderer = {
    ...deps.renderer,
    async exportSvg(input) {
      const existing = saved.get(input.id);
      if (existing) return existing;
      const svg = await renderSvg({ board: input.artboard, image: async () => 'data:image/png;base64,AA==' });
      painted.push(svg);
      const asset: Asset = { id: input.id, name: input.name, folderId: null, createdAt: 0, mime: 'image/svg+xml', bytes: svg.length,
        trashedAt: null, blob: 'b'.repeat(64), probe: {},
        provenance: { operation: 'canvas.export.svg', sourceIds: [], params: { revision: input.revision } } };
      saved.set(input.id, asset);
      return asset;
    },
  };
  const { service } = bindCanvas({ ...deps, renderer });
  const documentId = randomUUID(), artboardId = randomUUID();
  await service.create({ id: documentId, name: 'Poster', pageId: randomUUID(), artboardId });
  const target = { documentId, artboardId };
  const visible: Layer = { id: randomUUID(), parentId: null, name: 'Visible', bounds: { x: 0.1, y: 0.1, width: 0.4, height: 0.2 }, rotation: 0,
    content: { kind: 'shape', shape: 'rectangle', color: '#112233' } };
  const hidden: Layer = { ...visible, id: randomUUID(), name: 'Hidden', hidden: true,
    content: { kind: 'shape', shape: 'ellipse', color: '#445566' } };
  await service.add({ ...target, revision: 0, layer: visible });
  await service.add({ ...target, revision: 1, layer: hidden });
  const id = randomUUID();
  const exported = await service.exportSvg({ ...target, id });
  assert.equal(exported.id, id, 'The render port receives the stable output ID.');
  assert.equal(exported.mime, 'image/svg+xml', 'SVG export saves a vector library asset.');
  assert.equal(exported.name, 'Poster.svg', 'The asset is named after the document.');
  const svg = painted[0]!;
  assert.match(svg, /^<svg[^>]*width="1280" height="720"/, 'The SVG root keeps the artboard width and height.');
  assert.ok(svg.includes('#112233'), 'Visible artwork is painted.');
  assert.ok(!svg.includes('#445566'), 'Hidden layers are absent from the output.');
  assert.deepEqual(await service.exportSvg({ ...target, id }), exported, 'Reusing the result ID returns the same asset.');
  assert.equal(painted.length, 1, 'A reused ID does not paint the artboard again.');
});
