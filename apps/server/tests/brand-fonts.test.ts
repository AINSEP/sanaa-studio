import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { brand, document, fontRecord, outcome, type Outcome } from '@sanaa/contracts';
import { fixtureCatalog } from '../../../features/fonts/testing/index.js';
import { compose } from '../src/composition/index.js';
import { localAccessPolicy } from '../src/http/access.js';
import { route } from '../src/http/router.js';
import { createOwnerSession } from '../src/http/owner-session.js';

const ownerSession = createOwnerSession();
const ownerHeaders = { cookie: ownerSession.desktopCookie() };
const fontBytes = new Uint8Array(await readFile(new URL('../../../features/fonts/tests/fixtures/Abel-Regular.ttf', import.meta.url)));

type Call = (id: string, input: unknown, options?: { approval?: string; agent?: boolean }) => Promise<Outcome>;
type Studio = { address: string; call: Call; value(id: string, input: unknown): Promise<unknown> };

test('font import, active brand, selected-layer apply and font PNG share the owner tool path', async () => withStudio(async studio => {
  const fontId = await importFont(studio);
  const kit = await createKit(studio, fontId);
  const scene = await createScene(studio);
  const { documentId, artboardId, title, shape } = scene;
  const baseline = await png(studio, scene);
  const changed = document.parse(await studio.value('brand.apply_to_canvas', { documentId, artboardId, revision: 2 }));
  const layers = changed.pages[0]!.artboards[0]!.layers;
  assert.equal(changed.revision, 3, 'A multi-layer brand application creates exactly one canvas revision.');
  assert.deepEqual(layers[0]?.content, { ...title.content, color: '#123456', fontId }, 'Title receives brand ink and typography.');
  assert.deepEqual(layers[1]?.content, { ...shape.content, color: '#123456' }, 'Shapes get the color, not a font.');
  assert.equal((await studio.call('brand.apply_to_canvas', { documentId, artboardId, revision: 2 })).ok, false, 'Stale apply does not overwrite the new edit.');
  const undone = document.parse(await studio.value('canvas.history.undo', { documentId, revision: 3 }));
  assert.deepEqual(undone.pages[0]?.artboards[0]?.layers, [title, shape], 'One undo restores both layers and the earlier font.');
  await studio.value('canvas.layer.set_font', { documentId, artboardId, revision: 4, id: title.id, fontId });
  const withFont = await png(studio, scene);
  assert.notDeepEqual(withFont, baseline, 'Changing only the installed font changes Sharp’s rendered PNG.');
  const info = await sharp(withFont).metadata();
  assert.equal(info.width, 1280, 'The changed font produces a real artboard-sized PNG.');
  await checkDeletion(studio, kit.id);
}));

async function importFont(studio: Studio) {
  const headers = ownerHeaders;
  const unauthorized = await fetch(studio.address + '/api/uploads/font', { method: 'POST', body: fontBytes });
  assert.equal(unauthorized.status, 403, 'Font staging is owner-only.');
  const response = await fetch(studio.address + '/api/uploads/font', { method: 'POST', headers, body: fontBytes });
  assert.equal(response.status, 200, 'A local font can be staged through the media boundary.');
  const { uploadId } = await response.json() as { uploadId: string };
  const id = randomUUID();
  const font = fontRecord.parse(await studio.value('fonts.install', { id, uploadId }));
  assert.equal(font.name, 'Abel', 'Installation inspects the actual OpenType family name.');
  assert.equal(font.source.kind, 'local', 'Local import records its actual source.');
  return id;
}

async function createKit(studio: Studio, fontId: string) {
  const id = randomUUID();
  const kit = brand.parse(await studio.value('brand.create', { id, name: 'Test brand', fonts: [fontId],
    logos: [], palette: [{ name: 'Ink', color: '#123456' }], voice: 'Warm and clear.' }));
  await studio.value('brand.set_active', { id });
  const read = await studio.call('brand.get', {}, { agent: true });
  assert.deepEqual(read, { ok: true, value: kit }, 'The agent reads the full active brand through the dispatcher.');
  return kit;
}

async function createScene(studio: Studio) {
  const documentId = randomUUID(), artboardId = randomUUID();
  const target = { documentId, artboardId };
  await studio.value('canvas.document.create', { id: documentId, pageId: randomUUID(), artboardId, name: 'Typography' });
  const common = { name: 'Layer', parentId: null, rotation: 0, bounds: { x: 0.1, y: 0.1, width: 0.5, height: 0.13 } };
  const title = { ...common, id: randomUUID(), content: { kind: 'text', text: 'Brand Studio!', color: '#339955' } } as const;
  const shape = { ...common, id: randomUUID(), bounds: { ...common.bounds, y: 0.4 },
    content: { kind: 'shape', shape: 'rectangle', color: '#888888' } } as const;
  await studio.value('canvas.layer.add', { ...target, revision: 0, layer: title });
  await studio.value('canvas.layer.add', { ...target, revision: 1, layer: shape });
  await studio.value('canvas.interaction.set', { ...target, selection: [title.id, shape.id] });
  return { ...target, title, shape };
}

async function png(studio: Studio, input: { documentId: string; artboardId: string }) {
  const id = randomUUID();
  await studio.value('canvas.export.png', { documentId: input.documentId, artboardId: input.artboardId, id });
  const response = await fetch(studio.address + '/api/assets/' + id, { headers: ownerHeaders });
  assert.equal(response.status, 200, 'The derived asset is served by Library.');
  return Buffer.from(await response.arrayBuffer());
}

async function checkDeletion(studio: Studio, id: string) {
  const deleteInput = { id, revision: 0 };
  const pending = await studio.call('brand.delete', deleteInput);
  assert.ok(!pending.ok && pending.code === 'approval_required', 'Even an owner delete request opens a review card first.');
  const agent = await studio.call('brand.delete', deleteInput, { agent: true });
  assert.ok(!agent.ok && agent.code === 'approval_required', 'An agent cannot delete directly.');
  const tickets = await studio.value('studio.approvals.list', {}) as { id: string; tool: string }[];
  const [stale, declined] = tickets.filter(ticket => ticket.tool === 'brand.delete');
  assert.ok(stale && declined, 'Both pending requests are visible to the owner.');
  await studio.value('chat.approval.respond', { id: declined.id, approve: false });
  assert.equal((await studio.call('brand.delete', deleteInput, { approval: declined.id })).ok, false, 'Declining invalidates the ticket.');
  await studio.value('brand.update', { id, revision: 0, changes: { voice: 'Changed after review.' } });
  assert.equal((await studio.call('brand.delete', deleteInput, { approval: stale.id })).ok, false, 'A stale review cannot delete the updated brand.');
  await studio.call('brand.delete', { id, revision: 1 });
  const [fresh] = await studio.value('studio.approvals.list', {}) as { id: string }[];
  assert.ok(fresh, 'The latest revision can be reviewed.');
  assert.equal((await studio.call('brand.delete', { id, revision: 1 }, { approval: fresh.id })).ok, true, 'The exact current revision can be removed with approval.');
  assert.equal(await studio.value('brand.get', {}), null, 'Deletion clears the active pointer.');
}

async function withStudio(work: (studio: Studio) => Promise<void>) {
  const root = await mkdtemp(resolve('.cache', 'brand-fonts-'));
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false, fontCatalog: fixtureCatalog([]) });
  await host.settings.setLocalAccess('locked');
  let address = '';
  const server = createServer((req, res) => { void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken: 'a'.repeat(64), studio: root }, req, res); });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const bound = server.address();
    assert.ok(bound && typeof bound !== 'string', 'The Studio test has a loopback listener.');
    address = 'http://127.0.0.1:' + bound.port;
    const call: Call = async (id, input, options = {}) => {
      const response = await fetch(address + '/api/tools/' + (options.agent ? 'agent' : 'call'), { method: 'POST',
        headers: { ...ownerHeaders, 'content-type': 'application/json' }, body: JSON.stringify({ id, input, approval: options.approval }) });
      return outcome.parse(await response.json());
    };
    await work({ address, call, async value(id, input) {
      const result = await call(id, input);
      assert.ok(result.ok, id + ' should succeed. ' + JSON.stringify(result));
      return result.value;
    } });
  } finally {
    server.close();
    server.closeAllConnections();
    await host.close();
    await rm(root, { recursive: true, force: true });
  }
}

test('brand activation and font files survive a server restart with no catalog connection', async () => {
  const root = await mkdtemp(resolve('.cache', 'brand-persist-'));
  const config = { root, path: '', parentPid: process.pid, pid: process.pid, windows: false,
    fontCatalog: fixtureCatalog([], { isOffline: () => true }) };
  let host: Awaited<ReturnType<typeof compose>> | undefined;
  try {
    host = await compose(config);
    const { uploadId } = await host.files.stage(Buffer.from(fontBytes), { kind: 'font' });
    const font = randomUUID(), id = randomUUID();
    await value(host, 'fonts.install', { id: font, uploadId });
    await value(host, 'brand.create', { id, name: 'Offline brand', fonts: [font], logos: [], palette: [], voice: 'Quiet.' });
    await value(host, 'brand.set_active', { id });
    await host.close();
    host = undefined;
    host = await compose(config);
    const kit = brand.parse(await value(host, 'brand.get', {}));
    assert.deepEqual(kit.fonts, [font], 'The active kit and its font IDs persist across hosts.');
    assert.match(String(await value(host, 'fonts.outline', { id: font, text: 'Offline' })), /^M/, 'The typeface renders after a cold offline start.');
  } finally {
    await host?.close();
    await rm(root, { recursive: true, force: true });
  }
});

async function value(host: Awaited<ReturnType<typeof compose>>, id: string, input: unknown) {
  const result = await host.dispatcher.call({ id, input }, 'owner');
  assert.ok(result.ok, 'Expected a successful ' + id);
  return result.value;
}
