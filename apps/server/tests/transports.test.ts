import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { asset, libraryCounts, outcome } from '@sanaa/contracts';
import sharp from 'sharp';
import { compose } from '../src/composition/index.js';
import { localAccessPolicy } from '../src/http/access.js';
import { route } from '../src/http/router.js';
import { createOwnerSession } from '../src/http/owner-session.js';

const ownerSession = createOwnerSession();
const ownerHeaders = { cookie: ownerSession.desktopCookie() };

test('loopback and MCP share authorization, and canvas export writes real library PNG bytes', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-http-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  let address = '';
  const server = createServer((req, res) => { void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken: 'a'.repeat(64), studio: root }, req, res); });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const bound = server.address();
    assert.ok(bound && typeof bound !== 'string', 'The test listener has a loopback port.');
    address = 'http://127.0.0.1:' + bound.port;
    const importId = await importPng(address);
    await verifyMcp({ address, importId });
    await exportCanvas({ address, importId });
    await newMedia(address);
  } finally {
    server.close();
    server.closeAllConnections();
    await host.close();
    await rm(root, { force: true, recursive: true });
  }
});

async function importPng(address: string) {
  const invalid = await fetch(address + '/api/tools/call', { method: 'POST', headers: { origin: 'https://other.invalid' } });
  assert.equal(invalid.status, 403, 'Cross-origin writes do not reach the dispatcher.');
  const png = await sharp({ create: { width: 20, height: 10, channels: 4, background: '#4f46e5' } }).png().toBuffer();
  const uploaded = await fetch(address + '/api/uploads', { method: 'POST', headers: ownerHeaders, body: new Uint8Array(png) });
  assert.equal(uploaded.status, 200, 'The owner can stage a supported media file.');
  const { uploadId } = await uploaded.json() as { uploadId: string };
  const input = { id: uploadId, uploadId, name: 'Swatch', folderId: null };
  const created = await call(address, 'asset.import', input);
  assert.ok(created.ok, 'A staged owner upload can be imported.');
  assert.deepEqual(await call(address, 'asset.import', input), created, 'The import can be replayed after staging has been released.');
  return uploadId;
}

async function newMedia(address: string) {
  const before = await readCounts(address);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 15 24"><script/></svg>';
  const file = await uploadMedia({ address, name: 'Drawing.svg', body: svg });
  assert.equal(file.mime, 'image/svg+xml');
  assert.deepEqual(file.probe, { width: 15, height: 24 });
  const preview = await fetch(address + '/api/assets/' + file.id, { headers: ownerHeaders });
  assert.equal(preview.headers.get('content-type'), 'image/svg+xml');
  assert.match(preview.headers.get('content-security-policy') ?? '', /^sandbox; default-src 'none'/);
  assert.equal(await preview.text(), svg, 'Library imports preserve originals');
  const listed = await call(address, 'library.list', { kind: 'vector' });
  assert.ok(listed.ok);
  assert.deepEqual((listed.value as { items: unknown[] }).items, [file]);
  assert.deepEqual(await readCounts(address), { ...before, all: before.all + 1, images: before.images + 1 }, 'Vector artwork is counted with the images.');

  const body = '{"format":"vectorcraft","version":4,"document":{}}';
  const project = await uploadMedia({ address, name: 'Drawing.vectorcraft', body });
  const reply = await fetch(address + '/api/assets/' + project.id, { headers: ownerHeaders });
  assert.equal(reply.headers.get('content-type'), 'application/x-craft-project');
  assert.equal(reply.headers.get('content-disposition'), 'attachment');
  assert.equal(await reply.text(), body);
  assert.deepEqual(project.provenance?.params, { engine: 'vectorcraft', originalExtension: '.vectorcraft' });
}

async function readCounts(address: string) {
  const counts = await call(address, 'library.counts', {});
  assert.ok(counts.ok);
  return libraryCounts.parse(counts.value);
}

async function uploadMedia({ address, name, body }: { address: string; name: string; body: string }) {
  const upload = await fetch(address + '/api/uploads?' + new URLSearchParams({ name }), { method: 'POST', headers: ownerHeaders, body });
  assert.equal(upload.status, 200);
  const { uploadId } = await upload.json() as { uploadId: string };
  const result = await call(address, 'asset.import', { id: uploadId, uploadId, name, folderId: null });
  assert.ok(result.ok);
  return asset.parse(result.value);
}

async function verifyMcp(input: { address: string; importId: string }) {
  const { address, importId } = input;
  const mcp = new Client({ name: 'transport-test', version: '0.1.0' });
  try {
    await mcp.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp')));
    const { tools } = await mcp.listTools();
    assert.deepEqual(tools.map(tool => tool.name), ['search_tools', 'describe_tool', 'execute_delegated_tool', 'execute_readonly_delegated_tool', 'wait_for']);
    await verifyMcpRead(mcp, address, importId);
    await verifyMcpRename(mcp, address, importId);
    const input = { id: 'asset.trash', input: { id: importId } };
    const response = await mcp.callTool({ name: 'execute_delegated_tool', arguments: { toolId: input.id, input: input.input } });
    assert.equal(response.isError, true, 'MCP cannot trash the asset without owner confirmation.');
    const list = await call(address, 'studio.approvals.list', {});
    const ticket = list.ok ? (list.value as Array<{ id: string; tool: string }>).find(entry => entry.tool === input.id)?.id : undefined;
    assert.ok(ticket, 'The owner receives the verified approval.');
    assert.equal((await approvedCall(address, { id: input.id, input: input.input, approval: ticket })).ok, true, 'The owner can approve once.');
    assert.equal((await call(address, 'asset.restore', { id: importId })).ok, true, 'The source remains recoverable.');
  } finally { await mcp.close(); }
}

async function verifyMcpRename(mcp: Client, address: string, id: string) {
  const rename = await mcp.callTool({ name: 'execute_delegated_tool', arguments: { toolId: 'asset.rename', input: { id, name: 'New name' } } });
  assert.equal(rename.isError ?? false, false);
  const result = await call(address, 'asset.get', { id });
  assert.ok(result.ok);
  assert.equal(asset.parse(result.value).name, 'New name');
  assert.deepEqual(await call(address, 'studio.approvals.list', {}), { ok: true, value: [] });
}

async function verifyMcpRead(mcp: Client, address: string, id: string) {
  const result = await mcp.callTool({ name: 'execute_readonly_delegated_tool', arguments: { toolId: 'asset.get', input: { id } } });
  const expected = await call(address, 'asset.get', { id });
  assert.ok(expected.ok, 'The owner can read the imported asset.');
  assert.deepEqual(result.content, [{ type: 'text', text: JSON.stringify(expected.value) }],
    'The read-only MCP client receives the same asset as the HTTP tool.');
}

async function exportCanvas(input: { address: string; importId: string }) {
  const { address, importId } = input;
  const documentId = randomUUID(), artboardId = randomUUID(), outputId = randomUUID(), layerId = randomUUID();
  assert.equal((await call(address, 'canvas.document.create', { id: documentId, name: 'Test artboard', pageId: randomUUID(), artboardId })).ok, true, 'The owner creates a canvas.');
  const edit = await call(address, 'canvas.layer.add', { documentId, artboardId, revision: 0, layer: {
    id: layerId, name: 'Swatch', parentId: null, bounds: { x: 0, y: 0, width: 0.5, height: 0.5 },
    rotation: 0, content: { kind: 'image', assetId: importId },
  } });
  assert.ok(edit.ok, 'The canvas can reference a library original.');
  const selected = await call(address, 'canvas.interaction.set', { documentId, artboardId, selection: [layerId], viewport: { x: 0.3, y: -0.2, zoom: 2 } });
  assert.equal(selected.ok, true, 'The live editor has a selection and a non-default camera.');
  const exported = await call(address, 'canvas.export.png', { documentId, artboardId, id: outputId });
  assert.equal(exported.ok, true, 'Sharp produces a derived library asset.');
  const url = address + '/api/assets/' + outputId;
  const file = await fetch(url, { headers: ownerHeaders });
  const png = Buffer.from(await file.arrayBuffer());
  const { data, info } = await sharp(png).extract({ width: 1, height: 1, left: 100, top: 100 }).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4, 'Canvas export preserves transparency.');
  assert.deepEqual([...data], [79, 70, 229, 255], 'The real rendered PNG contains the imported swatch.');
  await assertCanvasExportIsViewIndependent({ address, documentId, artboardId, png });
  const partial = await fetch(url, { headers: { ...ownerHeaders, range: 'bytes=0-7' } });
  assert.equal(partial.status, 206, 'Local media can be streamed as a bounded range.');
  assert.equal(Buffer.from(await partial.arrayBuffer()).toString('hex'), '89504e470d0a1a0a', 'The file starts with the PNG signature.');
  for (const range of ['bytes=invalid', 'bytes=0-7,16-23']) {
    const full = await fetch(url, { headers: { ...ownerHeaders, range } });
    assert.equal(full.status, 200, 'Ignored ranges serve the full file.');
    assert.deepEqual(Buffer.from(await full.arrayBuffer()), png);
  }
  const outOfBounds = await fetch(url, { headers: { ...ownerHeaders, range: `bytes=${png.length}-` } });
  assert.equal(outOfBounds.status, 416);
  assert.equal(outOfBounds.headers.get('content-range'), `bytes */${png.length}`);
}

async function assertCanvasExportIsViewIndependent({ address, documentId, artboardId, png }: {
  address: string; documentId: string; artboardId: string; png: Buffer;
}) {
  const restored = await call(address, 'canvas.interaction.set', { documentId, artboardId, selection: [], viewport: { x: 0, y: 0, zoom: 1 } });
  assert.equal(restored.ok, true);
  const id = randomUUID();
  assert.equal((await call(address, 'canvas.export.png', { documentId, artboardId, id })).ok, true);
  const clean = Buffer.from(await (await fetch(address + '/api/assets/' + id, { headers: ownerHeaders })).arrayBuffer());
  assert.deepEqual(png, clean, 'Selection and viewport changes do not affect a saved artboard export.');
}

function call(address: string, id: string, input: unknown) { return approvedCall(address, { id, input }); }
async function approvedCall(address: string, request: { id: string; input: unknown; approval?: string }) {
  const response = await fetch(address + '/api/tools/call', {
    method: 'POST', headers: { ...ownerHeaders, 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  return outcome.parse(await response.json());
}
