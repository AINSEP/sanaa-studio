import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import sharp from 'sharp';
import { asset, canvasMediaLinks, document } from '@sanaa/contracts';
import { compose } from '../src/composition/index.js';

type Host = Awaited<ReturnType<typeof compose>>;
type BoardTarget = { documentId: string; artboardId: string };
const call = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');

async function value(host: Host, id: string, input: unknown) {
  const result = await call(host, id, input);
  assert.ok(result.ok, id + ' returns a successful tool response.');
  return result.value;
}

test('missing library bytes leave the canvas open and layer relink can be undone', async () => {
  const root = await mkdtemp(join('.cache', 'canvas-media-'));
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false });
  try {
    const placed = await setup(host);
    const { target, layer, source, replacement } = placed;
    const request = { ...target, id: layer, assetId: replacement.id };
    assert.equal(canvasMediaLinks.parse(await value(host, 'canvas.media.links', target))[0]?.state, 'available', 'The imported blob is available.');
    const blob = host.library.locate(source).path;
    await rename(blob, join(root, 'moved.png'));
    const missing = canvasMediaLinks.parse(await value(host, 'canvas.media.links', target));
    assert.deepEqual(missing, [{ layerId: layer, assetId: source.id, state: 'missing' }], 'The link retains its stable asset ID.');
    assert.equal(document.parse(await value(host, 'canvas.state.get', { documentId: target.documentId })).revision, 1, 'Missing media does not change the document.');
    const exportAttempt = await call(host, 'canvas.export.png', { ...target, id: randomUUID() });
    assert.ok(!exportAttempt.ok && exportAttempt.code === 'not_found', 'Export refuses missing media without an incident.');
    await value(host, 'canvas.media.relink', { ...request, revision: 1 });
    assert.deepEqual(canvasMediaLinks.parse(await value(host, 'canvas.media.links', target))[0], {
      layerId: layer, assetId: replacement.id, state: 'available',
    }, 'Relink updates the asset reference.');
    await value(host, 'canvas.history.undo', { documentId: target.documentId, revision: 2 });
    assert.deepEqual(canvasMediaLinks.parse(await value(host, 'canvas.media.links', target)), missing, 'Undo restores the earlier missing link.');
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('SVG export saves the painted artboard as a vector Library asset', async () => {
  const root = await mkdtemp(join('.cache', 'canvas-svg-'));
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false });
  try {
    const documentId = randomUUID(), artboardId = randomUUID();
    const target = { documentId, artboardId };
    await value(host, 'canvas.document.create', { id: documentId, artboardId, name: 'Vector', pageId: randomUUID() });
    await value(host, 'canvas.layer.add', { ...target, revision: 0, layer: {
      id: randomUUID(), name: 'Visible', parentId: null, bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, rotation: 0,
      content: { kind: 'shape', shape: 'rectangle', color: '#112233' },
    } });
    await value(host, 'canvas.layer.add', { ...target, revision: 1, layer: {
      id: randomUUID(), name: 'Hidden', parentId: null, bounds: { x: 0.2, y: 0.2, width: 0.2, height: 0.2 }, rotation: 0, hidden: true,
      content: { kind: 'shape', shape: 'ellipse', color: '#445566' },
    } });
    const id = randomUUID();
    const exported = asset.parse(await value(host, 'canvas.export.svg', { ...target, id }));
    assert.equal(exported.mime, 'image/svg+xml', 'The Library stores the export as a vector asset.');
    assert.equal(exported.name, 'Vector.svg', 'The asset is named after the document.');
    const svg = await readFile(host.library.locate(exported).path, 'utf8');
    assert.match(svg, /^<svg[^>]*width="1280" height="720"/, 'The SVG root keeps the artboard width and height.');
    assert.ok(svg.includes('#112233'), 'Visible artwork is painted.');
    assert.ok(!svg.includes('#445566'), 'Hidden layers are absent from the output.');
    assert.equal(asset.parse(await value(host, 'canvas.export.svg', { ...target, id })).id, id, 'Reusing the result ID returns the same asset.');
  } finally {
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
});

async function setup(host: Host) {
  const source = await importImage(host, '#001122');
  const replacement = await importImage(host, '#004455');
  const target = { documentId: randomUUID(), artboardId: randomUUID() };
  const layer = randomUUID();
  await value(host, 'canvas.document.create', { id: target.documentId, artboardId: target.artboardId, name: 'Media', pageId: randomUUID() });
  await value(host, 'canvas.layer.add', { ...target, revision: 0, layer: {
    id: layer, name: 'Photo', parentId: null, bounds: { x: 0.1, y: 0.1, width: 0.4, height: 0.4 }, rotation: 0,
    content: { kind: 'image', assetId: source.id },
  } });
  return { source, replacement, target, layer };
}

async function importImage(host: Host, background: string) {
  const bytes = await sharp({ create: { width: 12, height: 12, channels: 3, background } }).png().toBuffer();
  const { uploadId } = await host.files.stage(bytes);
  return asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name: 'Photo', folderId: null }));
}

async function exportBoard(context: TestContext) {
  const root = await mkdtemp(join('.cache', 'canvas-svg-'));
  const host = await compose({ root, path: '', pid: process.pid, parentPid: process.pid, windows: false }).catch(async error => {
    await rm(root, { recursive: true, force: true });
    throw error;
  });
  context.after(async () => {
    try { await host.close(); }
    finally { await rm(root, { recursive: true, force: true }); }
  });
  const target = { documentId: randomUUID(), artboardId: randomUUID() };
  await value(host, 'canvas.document.create', { id: target.documentId, artboardId: target.artboardId, name: 'Vector', pageId: randomUUID() });
  return { host, target };
}

test('SVG export embeds portrait pixels rotated by the JPEG EXIF orientation', async context => {
  const { host, target } = await exportBoard(context);
  const bytes = await sharp(Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 255, 255, 0]), {
    raw: { width: 3, height: 2, channels: 3 },
  }).jpeg({ chromaSubsampling: '4:4:4' }).withMetadata({ orientation: 6 }).toBuffer();
  const { uploadId } = await host.files.stage(bytes);
  const source = asset.parse(await value(host, 'asset.import', { id: randomUUID(), uploadId, name: 'Portrait', folderId: null }));
  assert.deepEqual([source.probe.width, source.probe.height], [2, 3]);
  await value(host, 'canvas.layer.add', { ...target, revision: 0, layer: {
    id: randomUUID(), name: 'Portrait', parentId: null, bounds: { x: 0, y: 0, width: 0.25, height: 2 / 3 }, rotation: 0,
    content: { kind: 'image', assetId: source.id },
  } });
  const exported = asset.parse(await value(host, 'canvas.export.svg', { ...target, id: randomUUID() }));
  const svg = await readFile(host.library.locate(exported).path, 'utf8');
  const embedded = /href="data:image\/png;base64,([^"]+)"/.exec(svg)?.[1];
  assert.ok(embedded, 'The SVG includes the embedded PNG.');
  const actual = await sharp(Buffer.from(embedded, 'base64')).raw().toBuffer({ resolveWithObject: true });
  const expected = await sharp(bytes).rotate(90).raw().toBuffer();
  assert.deepEqual([actual.info.width, actual.info.height], [2, 3]);
  assert.deepEqual(actual.data, expected);
});

async function addLabel(host: Host, target: BoardTarget, text: string) {
  await value(host, 'canvas.layer.add', { ...target, revision: 0, layer: {
    id: randomUUID(), name: 'Label', parentId: null, bounds: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, rotation: 0,
    content: { kind: 'text', text, color: '#112233', fontSize: 20 },
  } });
}

test('exports named after the same document are told apart by a number', async context => {
  const { host, target } = await exportBoard(context);
  const save = async (format: 'svg' | 'png', id: string = randomUUID()) =>
    asset.parse(await value(host, 'canvas.export.' + format, { ...target, id })).name;
  const first = randomUUID();
  assert.equal(await save('svg', first), 'Vector.svg');
  assert.equal(await save('svg'), 'Vector-2.svg');
  assert.equal(await save('svg'), 'Vector-3.svg');
  assert.equal(await save('png'), 'Vector.png', 'Another format does not share the name.');
  assert.equal(await save('svg', first), 'Vector.svg', 'A repeated request keeps the name it was given.');
});

test('SVG export refuses forbidden XML characters before publishing a Library asset', async context => {
  const { host, target } = await exportBoard(context);
  await addLabel(host, target, 'One\u000bTwo');
  const id = randomUUID();
  assert.deepEqual(await call(host, 'canvas.export.svg', { ...target, id }), {
    ok: false, code: 'invalid_input',
    message: 'Canvas text contains a character that SVG cannot represent. Remove it and try again.',
  });
  assert.deepEqual(await call(host, 'asset.get', { id }), {
    ok: false, code: 'not_found', message: 'Asset not found.',
  });
});

test('SVG fallback text preserves repeated spaces and positions each line', async context => {
  const { host, target } = await exportBoard(context);
  // The default typeface has no CJK, so each of these lines stays as text.
  await addLabel(host, target, 'One  & two 漢\r\n\r\nThree 漢\nFour 漢');
  const exported = asset.parse(await value(host, 'canvas.export.svg', { ...target, id: randomUUID() }));
  const svg = await readFile(host.library.locate(exported).path, 'utf8');
  const labels = svg.match(/<text\b[^>]*>.*?<\/text>/g);
  const style = 'xml:space="preserve" font-family="Arimo, sans-serif" font-size="20" fill="#112233"';
  assert.deepEqual(labels, [
    '<text x="320" y="200" ' + style + '>One  &amp; two 漢</text>',
    '<text x="320" y="224" ' + style + '></text>',
    '<text x="320" y="248" ' + style + '>Three 漢</text>',
    '<text x="320" y="272" ' + style + '>Four 漢</text>',
  ]);
});

test('SVG export draws default text as shapes from the packaged typeface, on the same baselines', async context => {
  const { host, target } = await exportBoard(context);
  await addLabel(host, target, 'Café Ω\n漢\nЮг');
  const exported = asset.parse(await value(host, 'canvas.export.svg', { ...target, id: randomUUID() }));
  const svg = await readFile(host.library.locate(exported).path, 'utf8');
  const shapes = [...svg.matchAll(/<path d="M[^"]+" transform="translate\(([^)]*)\) scale\(20\)" fill="#112233"\/>/g)].map(match => match[1]);
  assert.deepEqual(shapes, ['320 200', '320 248'], 'Lines the typeface covers need no typeface in the program that opens them.');
  assert.match(svg, /<text x="320" y="224" [^>]*>漢<\/text>/, 'A line it does not cover stays as text.');
});
