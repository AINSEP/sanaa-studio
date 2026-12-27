import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { toolRisks, type Asset, type Layer } from '@sanaa/contracts';
import { ZodError } from 'zod';
import { bindCanvas, migrations } from '../index.js';
import { createCanvasRepo } from '../src/adapters/sql/repo.js';
import { renderLayerSvg, renderSvg } from '../src/svg.js';
import { buildPenPath } from '../src/pen.js';
import { canvasTestDeps, createMemoryCanvas, runCanvasContract } from '../testing/index.js';
import { testDatabase } from '../../../development/test-support/sql.js';
import type { CanvasRenderer } from '../src/ports.js';

test('canvas memory repository satisfies the document contract', () => runCanvasContract(createMemoryCanvas()));
test('canvas SQL repository satisfies the document contract', async () => {
  const db = await testDatabase(migrations);
  try { await runCanvasContract(createCanvasRepo(db.port)); }
  finally { db.close(); }
});

test('canvas.document.create sizes the first artboard from a preset, custom dimensions or the default', async () => {
  const { service, tools } = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const create = tools.find(tool => tool.id === 'canvas.document.create')!;
  const sizes = [
    [{}, [1280, 720]],
    [{ preset: 'instagram-square' }, [1080, 1080]],
    [{ preset: 'instagram-portrait' }, [1080, 1350]],
    [{ preset: 'story' }, [1080, 1920]],
    [{ preset: 'youtube' }, [1920, 1080]],
    [{ width: 16, height: 4096 }, [16, 4096]],
  ] as const;
  for (const [size, expected] of sizes) {
    const id = randomUUID();
    const pageId = randomUUID(), artboardId = randomUUID();
    const result = await create.execute({ id, name: 'Poster', pageId, artboardId, ...size }, { caller: 'agent' });
    const saved = await service.get(id);
    const board = saved.pages[0]?.artboards[0];
    assert.deepEqual(result, saved);
    assert.equal(board?.id, artboardId);
    assert.deepEqual([board?.width, board?.height], expected);
    assert.equal(saved.revision, 0);
  }
});

test('canvas.document.create refuses incomplete, conflicting and invalid sizes before saving', async () => {
  const { service, tools } = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const create = tools.find(tool => tool.id === 'canvas.document.create')!;
  const input = { id: randomUUID(), name: 'Poster', pageId: randomUUID(), artboardId: randomUUID() };
  const execute = (size: object) => create.execute({ ...input, ...size }, { caller: 'agent' });
  await assert.rejects(execute({ width: 1080 }), { code: 'invalid_input', message: /both width and height/ });
  await assert.rejects(execute({ preset: 'story', width: 1080, height: 1920 }), { code: 'invalid_input', message: /either an artboard preset or custom/ });
  await assert.rejects(execute({ width: 15, height: 4096 }), ZodError);
  await assert.rejects(execute({ width: 16, height: 16_385 }), ZodError);
  await assert.rejects(execute({ width: 1080.5, height: 1920 }), ZodError);
  await assert.rejects(execute({ preset: 'poster' }), ZodError);
  assert.deepEqual(await service.list({ limit: 10 }), []);
});

const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9, actual + ' is not ' + expected);

test('resize copy scales and pins layers, keeps the source and undoes in one step', async () => {
  const { service } = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const created = await service.create({ id: crypto.randomUUID(), name: 'Social', pageId: crypto.randomUUID(), artboardId: crypto.randomUUID() });
  const added = await service.addBoard({ documentId: created.id, revision: 0, pageId: created.pages[0]!.id,
    artboard: { id: crypto.randomUUID(), name: 'Wide', width: 1920, height: 1080 } });
  const artboardId = added.pages[0]!.artboards[1]!.id;
  const centred: Layer = { id: crypto.randomUUID(), parentId: null, name: 'Centred', rotation: 0,
    bounds: { x: 0.4, y: 0.4, width: 0.2, height: 0.2 }, content: { kind: 'shape', shape: 'rectangle', color: '#ffffff' } };
  const pinned: Layer = { id: crypto.randomUUID(), parentId: null, name: 'Pinned', rotation: 0,
    bounds: { x: 0.9, y: 0.9, width: 0.1, height: 0.1 }, content: { kind: 'text', text: 'Edge', color: '#ffffff' } };
  const target = { documentId: created.id, artboardId };
  await service.add({ ...target, revision: 1, layer: centred });
  await service.add({ ...target, revision: 2, layer: pinned });
  const before = await service.get(created.id);

  const resized = await service.resizeCopy({ ...target, revision: 3, preset: 'story' });
  const source = resized.pages[0]!.artboards[1]!;
  const copy = resized.pages[0]!.artboards[2]!;
  assert.equal(copy.name, 'Wide · story');
  assert.deepEqual([copy.width, copy.height], [1080, 1920], 'The copy uses the story size.');
  assert.deepEqual(source.layers, before.pages[0]!.artboards[1]!.layers, 'The source artboard is unchanged.');
  const copiedCentred = copy.layers.find(layer => layer.id === centred.id)!;
  near(copiedCentred.bounds.x + copiedCentred.bounds.width / 2, 0.5);
  near(copiedCentred.bounds.y + copiedCentred.bounds.height / 2, 0.5);
  const copiedPinned = copy.layers.find(layer => layer.id === pinned.id)!;
  near(copiedPinned.bounds.x + copiedPinned.bounds.width, 1);
  near(copiedPinned.bounds.y + copiedPinned.bounds.height, 1);
  assert.equal(copiedPinned.content.kind === 'text' && copiedPinned.content.text, 'Edge');

  const undone = await service.undo({ documentId: created.id, revision: 4 });
  assert.equal(undone.pages[0]!.artboards.length, 2, 'One undo removes the copy.');
});

test('canvas.artboard.delete checks revisions, preserves one artboard and supports undo and redo', async () => {
  const db = await testDatabase(migrations);
  try {
    const { service, tools } = bindCanvas(canvasTestDeps(createCanvasRepo(db.port)));
    const toolId = 'canvas.artboard.delete';
    const remove = tools.find(tool => tool.id === toolId)!;
    assert.equal(remove.risk, 'write');
    assert.equal(toolRisks(tools)[toolId], 'write');
    const documentId = randomUUID(), artboardId = randomUUID(), pageId = randomUUID();
    const target = { documentId, artboardId };
    await service.create({ ...target, id: documentId, name: 'Poster', pageId });
    await service.add({ ...target, revision: 0, layer: { id: randomUUID(), parentId: null, name: 'Title', rotation: 0,
      bounds: { x: 0.2, y: 0.2, width: 0.5, height: 0.2 }, content: { kind: 'text', text: 'Poster title', color: '#ffffff' } } });
    const storyId = randomUUID();
    const before = await service.addBoard({ documentId, revision: 1, pageId: randomUUID(), newPageName: 'Story',
      artboard: { id: storyId, name: 'Story', width: 1080, height: 1920 } });

    const execute = (id: string, revision: number) => remove.execute({ documentId, artboardId: id, revision }, { caller: 'agent' });
    await assert.rejects(execute(artboardId, 1), { code: 'conflict', message: /current revision/ });
    await assert.rejects(execute(randomUUID(), 2), { code: 'not_found', message: /Artboard not found/ });
    assert.deepEqual(await service.get(documentId), before);

    const after = { ...before, revision: 3, pages: [{ ...before.pages[0]!, artboards: [] }, before.pages[1]!] };
    assert.deepEqual(await execute(artboardId, 2), after, 'The only artboard on one page can be removed when another page has one.');
    assert.deepEqual((await service.historyList({ documentId })).undo[0], { command: 'artboard.delete', revision: 3 });
    await assert.rejects(execute(storyId, 3), { code: 'conflict', message: /last artboard/ });
    assert.deepEqual(await service.get(documentId), after);
    assert.deepEqual(await service.undo({ documentId, revision: 3 }), { ...before, revision: 4 });
    assert.deepEqual(await service.redo({ documentId, revision: 4 }), { ...after, revision: 5 });
  } finally { db.close(); }
});

test('canvas.artboard.preview uses the requested artboard and size without editing the canvas', async () => {
  const deps = canvasTestDeps(createMemoryCanvas());
  const renders: Array<Parameters<CanvasRenderer['previewPng']>[0]> = [];
  const renderer: CanvasRenderer = {
    ...deps.renderer,
    async previewPng(input) { renders.push(input); return 'cG5n'; },
    async exportPng() { assert.fail('A preview must not export a Library asset.'); },
  };
  const { service, tools } = bindCanvas({ ...deps, renderer });
  const documentId = randomUUID(), artboardId = randomUUID();
  const before = await service.create({ id: documentId, artboardId, name: 'Poster', pageId: randomUUID() });
  const tool = tools.find(item => item.id === 'canvas.artboard.preview')!;
  const preview = (options: object) => tool.execute({ documentId, artboardId, ...options }, { caller: 'agent' });
  assert.equal(tool.risk, 'read');
  assert.deepEqual(await preview({}), { content: [{ type: 'image', mimeType: 'image/png', data: 'cG5n' }] });
  await preview({ maxSize: 64 });
  await preview({ maxSize: 1024 });
  assert.deepEqual(renders, [512, 64, 1024].map(maxSize => ({ artboard: before.pages[0]!.artboards[0], maxSize })));
  for (const maxSize of [63, 1569, 64.5]) await assert.rejects(preview({ maxSize }), ZodError);
  await assert.rejects(preview({ artboardId: randomUUID() }), { code: 'not_found' });
  assert.equal(renders.length, 3);
  assert.deepEqual(await service.get(documentId), before);
});

test('SVG export breaks text where its box ends, as the canvas does', async () => {
  // The box is 50 px wide, which is 5000 thousandths of the 10 px type.
  // "Hello big" is 3890 wide and " world" adds 2667. Each M is 833, so six fit (4998).
  const layer: Layer = { id: randomUUID(), parentId: null, name: 'Copy', bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.6 }, rotation: 0,
    content: { kind: 'text', text: 'Hello big world\nMMMMMMM', color: '#112233', fontSize: 10 } };
  const svg = await renderSvg({ board: { id: randomUUID(), name: 'Poster', width: 100, height: 100, layers: [layer] }, image: async () => '' });
  const lines = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>(.*?)<\/text>/g)].map(match => match.slice(1));
  assert.deepEqual(lines, [['10', '20', 'Hello big'], ['10', '32', 'world'], ['10', '44', 'MMMMMM'], ['10', '56', 'M']]);
});

test('SVG export asks a chosen typeface to break its lines at the box of the layer', async () => {
  // The box is 50 px wide and the type 10 px, so lines break at five times the font size.
  const fontId = randomUUID();
  const layer: Layer = { id: randomUUID(), parentId: null, name: 'Copy', bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.6 }, rotation: 0,
    content: { kind: 'text', text: 'Hello big world', color: '#112233', fontSize: 10, fontId } };
  const asked: unknown[] = [];
  const svg = await renderSvg({ board: { id: randomUUID(), name: 'Poster', width: 100, height: 100, layers: [layer] }, image: async () => '',
    text: async request => { asked.push(request); return 'M0 0Z'; } });
  assert.deepEqual(asked, [{ id: fontId, text: 'Hello big world', width: 5 }]);
  assert.match(svg, /<path d="M0 0Z" transform="translate\(10 20\) scale\(10\)" fill="#112233"\/>/);
});

test('SVG export draws a default line as a shape when the typeface can outline it', async () => {
  const layer: Layer = { id: randomUUID(), parentId: null, name: 'Copy', bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.6 }, rotation: 0,
    content: { kind: 'text', text: 'Shape\nWords', color: '#112233', fontSize: 10 } };
  const board = { id: randomUUID(), name: 'Poster', width: 100, height: 100, layers: [layer] };
  const svg = await renderSvg({ board, image: async () => '', line: async line => line === 'Shape' ? 'M0 0Z' : null });
  assert.match(svg, /<path d="M0 0Z" transform="translate\(10 20\) scale\(10\)" fill="#112233"\/>/);
  assert.match(svg, /<text x="10" y="32" [^>]*font-family="Arimo, sans-serif"[^>]*>Words<\/text>/);
  const picture = await renderLayerSvg({ board, layer, image: async () => '', css: '@font-face{font-family:"Arimo"}' });
  assert.match(picture, /^<svg [^>]*><style>@font-face\{font-family:&quot;Arimo&quot;\}<\/style>/, 'A picture carries its own typeface.');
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

test('a document ten times the old size saves, reopens, undoes and exports', async () => {
  const db = await testDatabase(migrations);
  try {
    const repo = createCanvasRepo(db.port);
    const deps = canvasTestDeps(repo);
    let exported = '';
    const renderer: CanvasRenderer = { ...deps.renderer, async exportSvg(input) {
      exported = await renderSvg({ board: input.artboard, image: async () => '' });
      return deps.renderer.exportSvg(input);
    } };
    const { service } = bindCanvas({ ...deps, renderer });
    const documentId = randomUUID(), artboardId = randomUUID();
    const created = await service.create({ id: documentId, name: 'Large', pageId: randomUUID(), artboardId });
    const layers: Layer[] = Array.from({ length: 5000 }, (_, index) => ({ id: randomUUID(), parentId: null, name: 'Layer ' + index, rotation: 0,
      bounds: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, content: { kind: 'shape', shape: 'rectangle', color: '#112233' } }));
    const board = { ...created.pages[0]!.artboards[0]!, layers };
    const pages = [{ ...created.pages[0]!, artboards: [board] },
      ...Array.from({ length: 319 }, (_, index) => ({ id: randomUUID(), name: 'Page ' + index, artboards: [] }))];
    assert.ok(await repo.commit({ next: { ...created, pages, revision: 1 }, expected: 0, history: { past: [], future: [] } }));
    assert.deepEqual((await service.get(documentId)).pages[0]!.artboards[0]!.layers, layers);
    await service.add({ documentId, artboardId, revision: 1, layer: { ...layers[0]!, id: randomUUID() } }).then(
      () => assert.fail('The 5001st layer is past the budget.'), () => undefined);
    const edited = await service.addBoard({ documentId, revision: 1, pageId: pages[1]!.id, artboard: { id: randomUUID(), name: 'Second', width: 100, height: 100 } });
    assert.equal(edited.revision, 2);
    assert.equal((await service.undo({ documentId, revision: 2 })).pages[1]!.artboards.length, 0);
    await service.exportSvg({ documentId, artboardId, id: randomUUID() });
    assert.equal(exported.match(/#112233/g)?.length, 5000);
  } finally { db.close(); }
});

test('an 8000 px artboard holds a long paragraph, and a pen path of hundreds of anchors', async () => {
  const { service } = bindCanvas(canvasTestDeps(createMemoryCanvas()));
  const documentId = randomUUID(), artboardId = randomUUID();
  const created = await service.create({ id: documentId, name: 'Banner', pageId: randomUUID(), artboardId, width: 8000, height: 8000 });
  const paragraph = 'A long line of words for a very large poster. '.repeat(400);
  const layer: Layer = { id: randomUUID(), parentId: null, name: 'Body', rotation: 0, bounds: { x: 0, y: 0, width: 1, height: 1 },
    content: { kind: 'text', text: paragraph, color: '#000000', fontSize: 40 } };
  await service.add({ documentId, artboardId, revision: 0, layer });
  const saved = (await service.get(documentId)).pages[0]!.artboards[0]!;
  assert.equal(created.pages[0]!.artboards[0]!.width, 8000);
  const svg = await renderSvg({ board: saved, image: async () => '' });
  assert.ok(svg.includes('very large poster'));
  const anchors = Array.from({ length: 700 }, (_, index) => ({ point: { x: (index % 80) * 90, y: Math.floor(index / 80) * 90 } }));
  assert.ok(buildPenPath(anchors, { width: 8000, height: 8000, closed: false }));
});

test('SVG export draws the path of a chosen typeface and, at their places, the lines it left as text', async () => {
  const layer: Layer = { id: randomUUID(), parentId: null, name: 'Title', rotation: 0, bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 },
    content: { kind: 'text', text: 'A\n\u6f22', color: '#112233', fontSize: 10, fontId: randomUUID() } };
  const board = { id: randomUUID(), name: 'Poster', width: 100, height: 100, layers: [layer] };
  const svg = await renderSvg({ board, image: async () => '', text: async () => ({ path: 'M0 0Z', lines: [{ row: 1, text: '\u6f22' }] }) });
  assert.match(svg, /<path d="M0 0Z" transform="translate\(10 20\) scale\(10\)" fill="#112233"\/>/);
  assert.match(svg, /<text x="10" y="32" [^>]*>\u6f22<\/text>/);
});
