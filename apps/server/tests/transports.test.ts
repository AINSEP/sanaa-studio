import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { outcome } from '@sanaa/contracts';
import sharp from 'sharp';
import { compose } from '../src/composition/index.js';
import { route } from '../src/http/router.js';
import { createOwnerSession } from '../src/http/owner-session.js';

const ownerSession = createOwnerSession();
const ownerHeaders = { cookie: ownerSession.desktopCookie(), 'x-sanaa-request': 'studio' };
const mcpToken = 'a'.repeat(64);

test('loopback and MCP share authorization, and canvas export writes real library PNG bytes', async () => {
  const root = await mkdtemp(resolve('.cache', 'sanaa-http-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  let address = '';
  const server = createServer((req, res) => { void route({ address, host, ownerSession, mcpToken, studio: root }, req, res); });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const bound = server.address();
    assert.ok(bound && typeof bound !== 'string', 'The test listener has a loopback port.');
    address = 'http://127.0.0.1:' + bound.port;
    const importId = await importPng(address);
    await verifyMcp({ address, importId });
    await exportCanvas({ address, importId });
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

async function verifyMcp(input: { address: string; importId: string }) {
  const { address, importId } = input;
  assert.equal((await fetch(address + '/mcp', { method: 'POST' })).status, 401, 'An unauthenticated MCP request is refused.');
  const mcp = new Client({ name: 'transport-test', version: '0.1.0' });
  try {
    await mcp.connect(new StreamableHTTPClientTransport(new URL(address + '/mcp'), {
      requestInit: { headers: { authorization: 'Bearer ' + mcpToken } },
    }));
    const { tools } = await mcp.listTools();
    assert.deepEqual(tools.map(tool => tool.name), ['search_tools', 'describe_tool', 'execute_delegated_tool', 'execute_readonly_delegated_tool']);
    const rename = await mcp.callTool({ name: 'execute_delegated_tool', arguments: { toolId: 'asset.rename', input: { id: importId, name: 'New name' } } });
    assert.equal(rename.isError, true, 'Even ordinary external writes require owner review.');
    assert.match(JSON.stringify(rename.content), /review approval/);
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
  const file = await fetch(address + '/api/assets/' + outputId, { headers: ownerHeaders });
  const png = Buffer.from(await file.arrayBuffer());
  const { data, info } = await sharp(png).extract({ width: 1, height: 1, left: 100, top: 100 }).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4, 'Canvas export preserves transparency.');
  assert.deepEqual([...data], [79, 70, 229, 255], 'The real rendered PNG contains the imported swatch.');
  await assertCanvasExportIsViewIndependent({ address, documentId, artboardId, png });
  const partial = await fetch(address + '/api/assets/' + outputId, { headers: { ...ownerHeaders, range: 'bytes=0-7' } });
  assert.equal(partial.status, 206, 'Local media can be streamed as a bounded range.');
  assert.equal(Buffer.from(await partial.arrayBuffer()).toString('hex'), '89504e470d0a1a0a', 'The file starts with the PNG signature.');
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
