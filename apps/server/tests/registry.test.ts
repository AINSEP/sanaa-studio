import { z } from 'zod';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { builtinRoutes, createRouteTable, defineTool, empty, registrySnapshot } from '@sanaa/contracts';
import { compose } from '../src/composition/index.js';
import { studioFile } from '../src/http/content.js';
import { createOwnerSession } from '../src/http/owner-session.js';
import { localAccessPolicy } from '../src/http/access.js';
import { route } from '../src/http/router.js';
import { createToolSurface } from '../src/wiring.js';

const mcpToken = 'b'.repeat(64);
const fixtureTool = (id: string) => defineTool({ id, description: 'A fixture module tool.', input: empty, example: {}, risk: 'read', run: () => id });

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-registry-'));
  await writeFile(join(root, 'index.html'), '<title>Sanaa Studio</title>');
  const host = await compose({ root, path: '', parentPid: process.pid, pid: process.pid, windows: false });
  const ownerSession = createOwnerSession();
  let address = '';
  const server = createServer((req, res) => { void route({ access: localAccessPolicy, address, host, ownerSession, mcpToken, studio: root }, req, res); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bound = server.address();
  assert.ok(bound && typeof bound !== 'string');
  address = 'http://127.0.0.1:' + bound.port;
  return {
    address, host, root, owner: { cookie: ownerSession.desktopCookie() },
    async close() {
      server.close();
      server.closeAllConnections();
      await host.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

test('the registry snapshot is an owner route with built-in routes and an empty module set', async () => {
  const app = await fixture();
  try {
    await app.host.settings.setLocalAccess('locked');
    const refused: Record<string, string>[] = [{}, { ...app.owner, authorization: 'Bearer ' + mcpToken }, { authorization: 'Bearer ' + mcpToken }];
    for (const headers of refused) assert.equal((await fetch(app.address + '/api/registry', { headers })).status, 403, JSON.stringify(Object.keys(headers)));
    const response = await fetch(app.address + '/api/registry', { headers: app.owner });
    assert.equal(response.status, 200);
    const snapshot = registrySnapshot.parse(await response.json());
    assert.deepEqual(snapshot.routes, createRouteTable(builtinRoutes).routes);
    assert.deepEqual(snapshot.sidebar.map(entry => entry.path), ['/library', '/canvas', '/video', '/brand', '/modules', '/plugins', '/agent-plugins', '/skills', '/connectors', '/secrets', '/observability', '/settings']);
    assert.deepEqual({ installed: snapshot.installed, slots: snapshot.slots }, { installed: [], slots: [] });
    assert.equal(snapshot.revision, app.host.routes.revision());
    const navigation = await (await fetch(app.address + '/api/navigation', { headers: app.owner })).json();
    assert.deepEqual(navigation, { route: '/library', version: 0, registryRevision: snapshot.revision });
  } finally { await app.close(); }
});

test('the registry revision rises when a tool batch attaches or detaches', async () => {
  const app = await fixture();
  try {
    const revision = async () => (await (await fetch(app.address + '/api/navigation', { headers: app.owner })).json() as { registryRevision: number }).registryRevision;
    const published = async () => await (await fetch(app.address + '/api/tools/catalog', { headers: app.owner })).json() as { revision: number; tools: { id: string }[] };
    const catalog = async () => (await published()).tools.map(tool => tool.id);
    const before = await revision();
    const handle = app.host.tools.attach([{ derived: { 'test.module': 'read' }, tools: [fixtureTool('test.module')] }]);
    assert.ok(await revision() > before);
    assert.ok((await catalog()).includes('test.module'), 'The published catalog is reseeded on attach.');
    assert.equal((await published()).revision, await revision(), 'The list carries the revision the page follows.');
    app.host.tools.detach(handle);
    assert.ok(await revision() > before + 1);
    assert.ok(!(await catalog()).includes('test.module'), 'The published catalog is reseeded on detach.');
    assert.equal((await published()).revision, await revision());
  } finally { await app.close(); }
});

test('named job events require a read tool that opts in', async () => {
  const app = await fixture();
  const id = randomUUID();
  const job = { id, state: 'succeeded' };
  const readJob = { description: 'Read a test job.', input: z.strictObject({ id: z.uuid() }), example: { id }, run: () => job };
  try {
    app.host.tools.attach([{ tools: [
      defineTool({ ...readJob, id: 'test.status', risk: 'read', jobEvents: true }),
      defineTool({ ...readJob, id: 'test.job.get', risk: 'read' }),
      defineTool({ ...readJob, id: 'test.write', risk: 'write', jobEvents: true }),
    ], derived: { 'test.status': 'read', 'test.job.get': 'read', 'test.write': 'write' } }]);
    const get = (query = '') => fetch(app.address + '/api/job-events/' + id + query, { headers: app.owner });
    const named = await get('?tool=test.status');
    assert.equal(named.status, 200);
    assert.equal(await named.text(), 'data: ' + JSON.stringify(job) + '\n\n');
    for (const tool of ['test.job.get', 'test.write']) {
      const response = await get('?tool=' + tool);
      assert.equal(response.status, 404, tool);
      assert.deepEqual(await response.json(), { ok: false, code: 'not_found', message: 'Job events are not available for this tool.' });
    }
    const fallback = await get();
    assert.equal(fallback.status, 404);
    assert.deepEqual(await fallback.json(), { ok: false, code: 'not_found', message: 'Video job not found.' });
    const catalog = await fetch(app.address + '/api/tools/catalog', { headers: app.owner });
    assert.equal(catalog.status, 200);
    const { tools: descriptors } = await catalog.json() as { tools: { id: string }[] };
    for (const tool of descriptors) assert.ok(!('jobEvents' in tool) && !('audit' in tool), tool.id);
  } finally { await app.close(); }
});

test('job streams follow replacements only while their declaration still opts in as a read', async () => {
  const app = await fixture();
  const id = randomUUID();
  const toolId = 'test.status';
  const input = z.strictObject({ id: z.uuid() });
  const batch = (risk: 'read' | 'write', jobEvents: true | undefined, run: () => unknown) => [{
    tools: [defineTool({ id: toolId, description: 'Read test job status.', input, example: { id }, risk, jobEvents, run })],
    derived: { [toolId]: risk },
  }];
  try {
    const url = app.address + '/api/job-events/' + id + '?tool=' + toolId;
    const surface = app.host.tools;
    let handle = surface.attach(batch('read', true, () => ({ id, state: 'running', progress: 1 })));
    const get = () => fetch(url, { headers: app.owner, signal: AbortSignal.timeout(5000) });
    const running = await get();
    const reader = running.body!.getReader();
    const next = async () => new TextDecoder().decode((await reader.read()).value);
    assert.match(await next(), /"progress":1/);
    handle = surface.prepare({ detach: [handle], attach: [batch('read', true, () => ({ id, state: 'running', progress: 2 }))] }).commit()[0]!;
    assert.match(await next(), /"progress":2/);
    let retiredReads = 0;
    const retired = () => { retiredReads++; return { id, state: 'succeeded' }; };
    handle = surface.prepare({ detach: [handle], attach: [batch('read', undefined, retired)] }).commit()[0]!;
    assert.deepEqual(await reader.read(), { done: true, value: undefined });
    assert.equal(retiredReads, 0);
    handle = surface.prepare({ detach: [handle], attach: [batch('read', true, () => ({ id, state: 'running' }))] }).commit()[0]!;
    const writing = await get();
    const writingReader = writing.body!.getReader();
    assert.equal((await writingReader.read()).done, false);
    surface.prepare({ detach: [handle], attach: [batch('write', true, retired)] }).commit();
    assert.deepEqual(await writingReader.read(), { done: true, value: undefined });
    assert.equal(retiredReads, 0);
  } finally { await app.close(); }
});

test('studio.navigate derives from workspace descriptors and refuses shell routes', async () => {
  const app = await fixture();
  try {
    const navigate = app.host.registry.get('studio.navigate');
    assert.ok(navigate);
    assert.match(navigate.description, /^Open Media, Canvas, Video, Brand or Fonts in the Studio workspace\./);
    for (const path of ['/settings', '/appearance', '/memory', '/activity', '/chat', '/canvas/poster', '/modules/photo-tools/adjust']) {
      const result = await app.host.dispatcher.call({ id: 'studio.navigate', input: { route: path } }, 'owner');
      assert.ok(!result.ok && result.code === 'invalid_input', path + ' is not agent-navigable.');
    }
    const opened = await app.host.dispatcher.call({ id: 'studio.navigate', input: { route: '/fonts' } }, 'owner');
    assert.deepEqual(opened, { ok: true, value: { route: '/fonts', version: 1 } });
    const context = await app.host.dispatcher.call({ id: 'studio.context.set', input: { route: '/settings', selectedIds: [], visibleIds: [] } }, 'owner');
    assert.ok(!context.ok && context.code === 'invalid_input', 'Page context only names workspace routes.');
  } finally { await app.close(); }
});

test('shell navigation resolves shell routes without changing the workspace poll', async () => {
  const app = await fixture();
  try {
    const id = 'studio.shell.navigate';
    const input = { route: '/settings' };
    assert.deepEqual(await app.host.dispatcher.call({ id, input }, 'owner'), { ok: true, value: input });
    assert.deepEqual(await app.host.dispatcher.call({ id, input }, 'agent'), { ok: true, value: input });
    assert.equal((await app.host.dispatcher.call({ id, input: { route: '/library' } }, 'owner')).ok, false);
    assert.equal(app.host.tools.catalog().some(tool => tool.id === id), true);
    assert.deepEqual(app.host.navigation(), { route: '/library', version: 0 });
  } finally { await app.close(); }
});

test('the page fallback serves registered routes and well-formed module pages, and 404s the rest', async () => {
  const app = await fixture();
  try {
    for (const path of ['/', '/library', '/canvas', '/canvas/poster-1', '/chat', '/settings', '/appearance', '/memory', '/activity', '/modules', '/modules/photo-tools/adjust']) {
      const reply = await fetch(app.address + path);
      assert.equal(reply.status, 200, path);
      assert.match(await reply.text(), /Sanaa Studio/);
    }
    for (const path of ['/modules/photo-tools', '/modules/photo-tools/adjust/extra', '/modules/Photo/adjust', '/unknown', '/library/extra', '/canvas/a/b', '/Library']) {
      assert.equal((await fetch(app.address + path)).status, 404, path);
    }
    const routes = createRouteTable([...builtinRoutes, { path: '/modules/photo-tools/adjust', kind: 'workspace', label: 'Adjust' }]);
    const page = await studioFile({ root: app.root, path: '/modules/photo-tools/adjust', routes });
    assert.equal(page.path, join(app.root, 'index.html'), 'A registered module page survives a browser refresh.');
    const removed = await studioFile({ root: app.root, path: '/modules/photo-tools/other', routes });
    assert.equal(removed.path, join(app.root, 'index.html'), 'A removed module page reaches Studio, which falls back to the Library.');
    await assert.rejects(studioFile({ root: app.root, path: '/modules/photo-tools', routes }), /Page not found/);
    await mkdir(join(app.root, 'assets', 'excalidraw'), { recursive: true });
    assert.equal((await fetch(app.address + '/assets/excalidraw')).status, 404, 'A folder is not a file.');
  } finally { await app.close(); }
});

test('the tool surface attaches and detaches batches atomically', () => {
  const surface = createToolSurface();
  const base = surface.attach([{ derived: { 'test.one': 'read' }, tools: [fixtureTool('test.one')] }]);
  assert.equal(surface.revision(), 1);
  assert.deepEqual(base.ids, ['test.one']);
  assert.throws(() => surface.attach([
    { derived: { 'test.two': 'read' }, tools: [fixtureTool('test.two')] },
    { derived: { 'test.one': 'read' }, tools: [fixtureTool('test.one')] },
  ]), /Duplicate tool ID/);
  assert.equal(surface.tools.has('test.two'), false, 'A rejected batch publishes nothing.');
  assert.equal(surface.revision(), 1);
  const module = surface.attach([{ derived: { 'test.two': 'read', 'test.three': 'read' }, tools: [fixtureTool('test.two'), fixtureTool('test.three')] }]);
  assert.equal(surface.revision(), 2);
  assert.deepEqual(surface.catalog().map(tool => tool.id), ['test.one', 'test.two', 'test.three']);
  assert.equal(surface.detach(module), true);
  assert.equal(surface.detach(module), false, 'A handle detaches once.');
  assert.equal(surface.revision(), 3);
  assert.deepEqual([...surface.tools.keys()], ['test.one']);
  assert.deepEqual(surface.catalog().map(tool => tool.id), ['test.one']);
});

test('page context retains every visible and selected ID', async () => {
  const app = await fixture();
  try {
    const before = await app.host.dispatcher.call({ id: 'get_page_context', input: {} }, 'agent');
    assert.ok(before.ok);
    const initial = before.value as { installableModules: unknown };
    const visibleIds = Array.from({ length: 101 }, () => randomUUID());
    const input = { route: '/library', selectedIds: visibleIds.slice(0, 21), visibleIds };
    assert.deepEqual(await app.host.dispatcher.call({ id: 'studio.context.set', input }, 'owner'), { ok: true, value: input });
    const context = await app.host.dispatcher.call({ id: 'get_page_context', input: {} }, 'agent');
    assert.equal(context.ok, true);
    if (context.ok) assert.deepEqual(context.value, { ...input, installableModules: initial.installableModules });
  } finally { await app.close(); }
});

test('a tool with an uncallable id or an example its input refuses cannot be defined', () => {
  const define = (id: string, example: { count: number }) => defineTool({ id, description: 'A checked tool.', risk: 'read',
    input: z.strictObject({ count: z.number().min(1) }), example, run: () => id });
  assert.equal(define('test.checked', { count: 1 }).id, 'test.checked');
  assert.throws(() => define('test.Checked-2', { count: 1 }), /not callable/);
  assert.throws(() => define('test.checked', { count: 0 }), /example its input refuses/);
});

test('tools that cannot be undone stay marked irreversible', async () => {
  const app = await fixture();
  try {
    for (const id of ['asset.trash', 'brand.delete', 'fonts.remove']) assert.equal(app.host.registry.get(id)?.risk, 'irreversible', id);
  } finally { await app.close(); }
});
