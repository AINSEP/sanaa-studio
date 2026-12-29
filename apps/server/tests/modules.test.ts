import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { defineTool, empty, moduleListing, Refusal, type ModuleDefinition } from '@sanaa/contracts';
import { fixtureModule } from '@sanaa/fixture';
import { gatedTool, probeModule, probeTool } from '@sanaa/fixture/testing';
import { modulesMigration } from '../src/adapters/sql/modules.js';
import { compose } from '../src/composition/index.js';
import { moduleCatalog, productionModules } from '../src/composition/modules.js';
import { registryDescriptors } from '../src/wiring.js';

type Host = Awaited<ReturnType<typeof compose>>;

async function withHost(modules: readonly ModuleDefinition[], work: (host: Host, root: string) => Promise<void>, root?: string) {
  const directory = root ?? await mkdtemp(join(tmpdir(), 'sanaa-modules-'));
  const host = await compose({ root: directory, path: '', parentPid: process.pid, pid: process.pid, windows: false, modules });
  try { await work(host, directory); }
  finally {
    await host.close();
    if (!root) await rm(directory, { recursive: true, force: true });
  }
}
const owner = (host: Host, id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
const approved = (host: Host, id: string, approval: string) => host.dispatcher.call({ id, input: {}, approval }, 'owner');
const install = (host: Host, id: string) => owner(host, 'modules.install', { id });
const uninstall = (host: Host, id: string) => owner(host, 'modules.uninstall', { id });
function visible(host: Host) {
  const snapshot = host.routes.snapshot();
  return {
    routes: snapshot.routes.some(route => route.path === '/modules/fixture/overview'),
    sidebar: snapshot.sidebar.some(entry => entry.path === '/modules/fixture/overview'),
    slots: snapshot.slots.map(slot => slot.id),
    tool: host.registry.has('fixture.inspect'),
    catalog: host.tools.catalog().some(tool => tool.id === 'fixture.inspect'),
    installed: snapshot.installed,
  };
}
function state(host: Host) {
  return { revision: host.routes.revision(), activations: host.routes.activations(), tools: [...host.registry.keys()].sort(), snapshot: host.routes.snapshot() };
}

test('installing and removing the fixture publishes and detaches its page, sidebar entry, panel and tool without a reload', () => withHost([fixtureModule], async host => {
  const before = host.routes.revision();
  assert.deepEqual(visible(host), { routes: false, sidebar: false, slots: [], tool: false, catalog: false, installed: [] });
  const added = await install(host, 'fixture');
  assert.ok(added.ok);
  assert.deepEqual(moduleListing.array().parse(added.value).map(item => [item.id, item.installed]), [['fixture', true]]);
  assert.deepEqual(visible(host), { routes: true, sidebar: true, slots: ['fixture.selection'], tool: true, catalog: true, installed: ['fixture'] });
  const afterInstall = host.routes.revision();
  assert.ok(afterInstall > before, 'The registry revision rises on install.');
  assert.deepEqual(await owner(host, 'fixture.inspect', { selectionIds: [] }), { ok: true, value: { count: 0 } });
  assert.deepEqual(await install(host, 'fixture'), added, 'Install is idempotent.');
  assert.equal(host.routes.revision(), afterInstall);
  const removed = await uninstall(host, 'fixture');
  assert.ok(removed.ok);
  assert.deepEqual(visible(host), { routes: false, sidebar: false, slots: [], tool: false, catalog: false, installed: [] });
  assert.ok(host.routes.revision() > afterInstall, 'The registry revision rises on uninstall.');
  const gone = await owner(host, 'fixture.inspect', { selectionIds: [] });
  assert.ok(!gone.ok && gone.code === 'not_found');
}));

test('a module manifest with 300 tools and more than 8 routes and slots activates every contribution', () => {
  const suffix = (index: number) => String.fromCharCode(97 + Math.floor(index / 26), 97 + index % 26);
  const tools = Array.from({ length: 300 }, (_, index) => probeTool('probe.tool_' + suffix(index)));
  const routes = Array.from({ length: 9 }, (_, index) => ({ path: '/modules/probe/page-' + suffix(index), kind: 'workspace' as const,
    label: 'Probe page ' + suffix(index), viewKey: 'probe.page-' + suffix(index), sidebar: { group: 'modules' as const, order: index, icon: 'flask-line' } }));
  const slots = Array.from({ length: 9 }, (_, index) => ({ slotId: 'canvas.inspector', id: 'probe.panel-' + suffix(index), order: index, viewKey: 'probe.panel-' + suffix(index) }));
  return withHost([probeModule({ tools, routes, slots })], async host => {
    const added = await install(host, 'probe');
    assert.ok(added.ok, JSON.stringify(added));
    for (const tool of tools) assert.ok(host.registry.has(tool.id), tool.id);
    assert.equal([...host.registry.keys()].filter(id => id.startsWith('probe.tool_')).length, 300);
    const snapshot = host.routes.snapshot();
    assert.equal(snapshot.routes.filter(route => route.path.startsWith('/modules/probe/')).length, 9);
    assert.equal(snapshot.slots.filter(slot => slot.id.startsWith('probe.panel-')).length, 9);
    assert.deepEqual(await owner(host, 'probe.tool_aa', {}), { ok: true, value: 'probe.tool_aa' });
  });
});

test('the owner module catalog lists available modules with their installed state', () => withHost([fixtureModule], async host => {
  assert.deepEqual(host.modules.catalog(), [{ id: 'fixture', label: 'Fixture module',
    description: 'A development module that proves pages, inspector panels and tools can be added and removed.', version: '0.1.0', installed: false }]);
  const unknown = await install(host, 'missing-module');
  assert.ok(!unknown.ok && unknown.code === 'not_found');
}));

test('a route collision, an unknown slot, a duplicate tool or a taken namespace rejects before anything is published', () => {
  const collision = probeModule({ routes: [{ path: '/modules/probe/a', kind: 'workspace', label: 'A' }, { path: '/modules/probe/a', kind: 'workspace', label: 'B' }] });
  const slot = probeModule({ slots: [{ slotId: 'canvas.toolbar', id: 'probe.panel', order: 1, viewKey: 'probe.panel' }] });
  const duplicate = probeModule({ id: 'probe', toolNamespace: 'studio', tools: [probeTool('studio.navigate')] });
  const namespace = probeModule({ id: 'probe', toolNamespace: 'fixture', tools: [probeTool('fixture.other')] });
  const mismatch = { ...probeModule(), contribute: () => ({ derived: {}, tools: [] }) };
  return [collision, slot, duplicate, namespace, mismatch].reduce((previous, definition) => previous.then(async () => {
    const root = await mkdtemp(join(tmpdir(), 'sanaa-modules-'));
    try {
      await withHost([fixtureModule, definition], async host => {
        assert.ok((await install(host, 'fixture')).ok);
        const before = state(host);
        const result = await install(host, 'probe');
        assert.ok(!result.ok && result.code === 'conflict', JSON.stringify(result));
        assert.deepEqual(state(host), before, 'Nothing was published.');
      }, root);
      await withHost([fixtureModule, definition], async host => {
        assert.deepEqual(host.routes.snapshot().installed, ['fixture'], 'The rejected module was not recorded.');
      }, root);
    } finally { await rm(root, { recursive: true, force: true }); }
  }), Promise.resolve());
});

test('module activation reads its independent risks once', () => {
  const probe = probeModule();
  let reads = 0;
  const definition: ModuleDefinition = {
    ...probe,
    contribute(context) {
      const contribution = probe.contribute(context);
      return { ...contribution, get derived() { reads++; return contribution.derived; } };
    },
  };
  return withHost([definition], async host => {
    assert.ok((await install(host, 'probe')).ok);
    assert.equal(reads, 1);
  });
});

test('module writes retain their activity records regardless of their declarations', () => {
  const tool = defineTool({ id: 'probe.write', description: 'Write a probe value.', input: empty, example: {}, risk: 'write',
    audit: false, run: () => 'recorded' });
  return withHost([probeModule({ tools: [tool] })], async host => {
    assert.ok((await install(host, 'probe')).ok);
    assert.deepEqual(await owner(host, tool.id, {}), { ok: true, value: 'recorded' });
    const activity = await owner(host, 'activity.list', {});
    assert.ok(activity.ok);
    assert.ok((activity.value as { tool: string }[]).some(row => row.tool === tool.id));
  });
});

test('installed modules come back after the server is composed again', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-modules-'));
  try {
    await withHost([fixtureModule], async host => { assert.ok((await install(host, 'fixture')).ok); }, root);
    await withHost([fixtureModule], async host => {
      assert.deepEqual(visible(host), { routes: true, sidebar: true, slots: ['fixture.selection'], tool: true, catalog: true, installed: ['fixture'] });
      assert.ok((await uninstall(host, 'fixture')).ok);
    }, root);
    await withHost([fixtureModule], async host => { assert.deepEqual(host.routes.snapshot().installed, []); }, root);
    await withHost([fixtureModule], async host => { assert.ok((await install(host, 'fixture')).ok); }, root);
    await withHost([], async host => {
      assert.deepEqual(host.routes.snapshot().installed, [], 'A recorded module missing from the catalog stays inactive.');
      assert.deepEqual(host.modules.catalog(), []);
    }, root);
    await withHost([fixtureModule], async host => { assert.deepEqual(host.routes.snapshot().installed, ['fixture'], 'It is restored once the catalog has it again.'); }, root);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('retrying a failed removal of a module that could not start keeps it removed after restart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sanaa-modules-'));
  const unavailable = { ...fixtureModule, checkReady: () => { throw new Error('The module is temporarily unavailable.'); } };
  try {
    await withHost([fixtureModule], async host => { assert.ok((await install(host, 'fixture')).ok); }, root);
    await withHost([unavailable], async host => {
      assert.deepEqual(host.routes.snapshot().installed, []);
      using db = new DatabaseSync(join(root, 'studio.sqlite'));
      db.exec("CREATE TRIGGER blocked_removal BEFORE DELETE ON studio_modules BEGIN SELECT RAISE(ABORT, 'Could not save module removal'); END");
      assert.equal((await uninstall(host, 'fixture')).ok, false);
      db.exec('DROP TRIGGER blocked_removal');
      assert.ok((await uninstall(host, 'fixture')).ok);
    }, root);
    await withHost([fixtureModule], async host => {
      assert.deepEqual(host.routes.snapshot().installed, []);
    }, root);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the agent can install a module and must request approval before removing it', () => withHost([fixtureModule], async host => {
  const descriptors = registryDescriptors(host.registry).map(tool => tool.id);
  assert.ok(descriptors.includes('modules.install'));
  assert.ok(descriptors.includes('modules.uninstall'));
  const input = { id: 'fixture' };
  const added = await host.dispatcher.call({ id: 'modules.install', input }, 'agent');
  assert.ok(added.ok);
  const agentRead = await host.dispatcher.call({ id: 'fixture.inspect', input: { selectionIds: [] } }, 'agent');
  assert.deepEqual(agentRead, { ok: true, value: { count: 0 } });
  const removed = await host.dispatcher.call({ id: 'modules.uninstall', input }, 'agent');
  assert.ok(!removed.ok && removed.code === 'approval_required');
  assert.deepEqual(host.routes.snapshot().installed, ['fixture']);
  const [card] = host.approvals.list();
  assert.equal(card?.tool, 'modules.uninstall');
  assert.deepEqual(card?.input, input);
  assert.deepEqual(card?.subject, { sentence: 'Uninstall the module {module}, including any engine it downloaded?',
    values: { module: 'Fixture module' }, complete: true });
}));

test('uninstalling a module revokes its pending approvals, aborts its jobs and refuses stale approvals after a reinstall', () => {
  const signals: AbortSignal[] = [];
  return withHost([probeModule({ tools: [gatedTool('probe.gated')], signals })], async host => {
    assert.ok((await install(host, 'probe')).ok);
    const asked = await owner(host, 'probe.gated', {});
    assert.ok(!asked.ok && asked.code === 'approval_required');
    const [pending] = host.approvals.list();
    assert.equal(pending?.tool, 'probe.gated');
    assert.ok((await uninstall(host, 'probe')).ok);
    assert.deepEqual(host.approvals.list(), [], 'The pending approval is gone.');
    assert.equal(signals[0]?.aborted, true, 'The activation signal aborted.');
    assert.ok((await install(host, 'probe')).ok);
    assert.equal(signals[1]?.aborted, false);
    const stale = await approved(host, 'probe.gated', pending!.id);
    assert.ok(!stale.ok && stale.code === 'approval_required', 'An approval from the old activation does not carry over.');
  });
});

test('a write queued before an uninstall does not run the removed tool', () => withHost([probeModule({ tools: [gatedTool('probe.gated')] })], async host => {
  assert.ok((await install(host, 'probe')).ok);
  const asked = await owner(host, 'probe.gated', {});
  assert.ok(!asked.ok);
  const [pending] = host.approvals.list();
  const removal = uninstall(host, 'probe');
  const queued = approved(host, 'probe.gated', pending!.id);
  assert.ok((await removal).ok);
  const result = await queued;
  assert.ok(!result.ok && result.code === 'unavailable', JSON.stringify(result));
}));

test('studio.navigate and page context follow module workspace routes as modules come and go', () => withHost([fixtureModule], async host => {
  const route = '/modules/fixture/overview';
  const navigate = () => owner(host, 'studio.navigate', { route });
  const before = await navigate();
  assert.ok(!before.ok && before.code === 'invalid_input');
  assert.ok((await install(host, 'fixture')).ok);
  assert.match(host.registry.get('studio.navigate')!.description, /Fixture overview/);
  assert.deepEqual(await navigate(), { ok: true, value: { route, version: 1 } });
  assert.ok((await owner(host, 'studio.context.set', { route, selectedIds: [], visibleIds: [] })).ok);
  assert.ok((await uninstall(host, 'fixture')).ok);
  assert.doesNotMatch(host.registry.get('studio.navigate')!.description, /Fixture/);
  const context = await owner(host, 'get_page_context', {});
  assert.deepEqual(context, { ok: true, value: { route: '/library', selectedIds: [], visibleIds: [], installableModules: [] } }, 'A removed page is no longer the context.');
  assert.deepEqual(host.navigation(), { route: '/library', version: 1 }, 'A removed page is forgotten; navigation keeps its version across tool rebuilds.');
  const after = await navigate();
  assert.ok(!after.ok && after.code === 'invalid_input');
}));

test('the fixture is only in the development catalog and its code loads only when named', async () => {
  const ids = (catalog: readonly ModuleDefinition[]) => catalog.map(module => module.manifest.id);
  const engines = { root: join(tmpdir(), 'sanaa-no-engines'), windows: false };
  const production = productionModules(engines);
  assert.ok(ids(production).includes('photocraft'));
  assert.ok(ids(production).includes('lightcraft'));
  assert.ok(ids(production).includes('pdfcraft'));
  assert.ok(ids(production).includes('soundcraft'));
  assert.ok(ids(production).includes('texturecraft'));
  assert.ok(ids(production).includes('effectcraft'));
  assert.ok(ids(production).includes('deckcraft'));
  assert.ok(ids(production).includes('vectorcraft'));
  assert.ok(ids(production).includes('materialcraft'));
  assert.ok(ids(production).includes('filmcraft'));
  assert.ok(ids(production).includes('anicraft'));
  assert.ok(!ids(production).includes('fixture'));
  const namespaces = production.map(module => module.manifest.toolNamespace);
  assert.equal(new Set(namespaces).size, namespaces.length, 'Production modules use distinct tool namespaces.');
  assert.ok(!ids(await moduleCatalog(undefined, engines)).includes('fixture'));
  assert.ok(!ids(await moduleCatalog('', engines)).includes('fixture'));
  assert.ok(ids(await moduleCatalog('fixture', engines)).includes('fixture'));
  await assert.rejects(moduleCatalog('photo-craft', engines), /Unknown development module/);
  const composition = await readFile(new URL('../src/composition/index.ts', import.meta.url), 'utf8');
  const catalog = await readFile(new URL('../src/composition/modules.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(composition, /@sanaa\/fixture/);
  assert.doesNotMatch(catalog, /^import .*@sanaa\/fixture/m, 'The fixture is never a static import.');
  await withHost([], async host => {
    assert.deepEqual(host.modules.catalog(), []);
    const refused = await install(host, 'fixture');
    assert.ok(!refused.ok && refused.code === 'not_found');
  });
});

test('the installed-modules migration checksum is pinned to its DDL', () => {
  assert.equal(modulesMigration.checksum, createHash('sha256').update(modulesMigration.sql).digest('hex'));
});

test('readiness refusal prevents a module from publishing or being saved', () => {
  const definition: ModuleDefinition = {
    ...fixtureModule,
    async checkReady(signal) {
      assert.equal(signal.aborted, false);
      throw new Refusal('unavailable', 'The engine could not start its sandbox.');
    },
  };
  return withHost([definition], async host => {
    const before = state(host);
    assert.deepEqual(await install(host, 'fixture'), {
      ok: false, code: 'unavailable', message: 'The engine could not start its sandbox.',
    });
    assert.deepEqual(state(host), before);
    assert.equal(host.modules.catalog().find(item => item.id === 'fixture')?.installed, false);
  });
});

test('refocusing a canvas tab does not make activity but changing the view does', () => withHost([], async host => {
  const call = (id: string, input: unknown) => host.dispatcher.call({ id, input }, 'owner');
  const target = { documentId: randomUUID(), artboardId: randomUUID(), view: randomUUID() };
  assert.ok((await call('canvas.document.create', { id: target.documentId, artboardId: target.artboardId, pageId: randomUUID(), name: 'Canvas' })).ok);
  assert.ok((await call('canvas.interaction.set', target)).ok);
  assert.ok((await call('canvas.interaction.set', { ...target, viewport: { x: 0, y: 0, zoom: 2 } })).ok);
  const activity = await call('activity.list', {});
  assert.ok(activity.ok);
  assert.equal((activity.value as { tool: string }[]).filter(row => row.tool === 'canvas.interaction.set').length, 1);
  const descriptor = host.tools.catalog().find(tool => tool.id === 'canvas.interaction.set');
  assert.ok(descriptor && !('audit' in descriptor));
}));
