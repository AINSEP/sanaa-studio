import assert from 'node:assert/strict';
import test from 'node:test';
import {
  builtinRoutes, createRouteTable, isModulePath, parseStudioPath, registrySnapshot, routeDescriptor, slotContribution, workspaceList,
} from '@sanaa/contracts';

const table = createRouteTable(builtinRoutes);
const sections = ['/plugins', '/agent-plugins', '/skills', '/connectors', '/secrets'];
const adjust = { path: '/modules/photo-tools/adjust', kind: 'workspace', label: 'Adjust', viewKey: 'photo-tools.adjust-page',
  sidebar: { group: 'modules', order: 10, icon: 'image-edit-line' } } as const;

test('the path parser accepts only lowercase kebab segments', () => {
  assert.deepEqual(parseStudioPath('/'), []);
  assert.deepEqual(parseStudioPath('/canvas/poster-1'), ['canvas', 'poster-1']);
  for (const path of ['', 'library', '/Library', '/canvas/', '//canvas', '/canvas/a b', '/canvas/%2e', '/canvas/x.y', '/' + 'a'.repeat(600)]) {
    assert.equal(parseStudioPath(path), undefined, path);
  }
  assert.equal(isModulePath('/modules/photo-tools/adjust'), true);
  for (const path of ['/modules/photo-tools', '/modules', '/modules/-bad/page', '/library/a/b']) assert.equal(isModulePath(path), false, path);
});

test('lookup returns a typed match and validates parameters', () => {
  assert.deepEqual(table.match('/library'), { route: table.get('/library'), path: '/library', params: {} });
  assert.deepEqual(table.match('/canvas')?.params, {}, 'The Canvas slug is optional.');
  assert.deepEqual(table.match('/canvas/poster-1')?.params, { slug: 'poster-1' });
  assert.equal(table.match('/canvas/' + 'a'.repeat(241)), undefined, 'An oversized slug is refused.');
  assert.equal(table.match('/canvas/a/b'), undefined, 'Extra segments are refused.');
  assert.equal(table.match('/library/extra'), undefined, 'A route without parameters takes no extra segments.');
  assert.equal(table.match('/unknown'), undefined);
  assert.equal(table.match('/modules/photo-tools/adjust'), undefined, 'Unregistered module pages never match.');
});

test('workspace and shell routes stay separate', () => {
  assert.deepEqual(table.workspace.map(route => route.path), ['/library', '/canvas', '/video', '/brand', '/fonts']);
  for (const path of ['/chat', '/settings', '/appearance', '/memory', '/activity', '/observability', ...sections]) assert.equal(table.get(path)?.kind, 'shell', path);
  assert.equal(workspaceList(table), 'Media, Canvas, Video, Brand or Fonts');
  assert.deepEqual(table.sidebar.map(entry => entry.path), ['/library', '/canvas', '/video', '/brand', '/modules', ...sections, '/observability', '/settings']);
  assert.deepEqual(table.routes.flatMap(route => route.tabOf ? [[route.path, route.tabOf.path, route.tabOf.tab]] : []),
    [['/fonts', '/brand', 'fonts'], ['/memory', '/settings', 'memory'], ['/activity', '/settings', 'activity'], ['/appearance', '/settings', 'appearance']]);
  assert.equal(table.get('/modules')?.kind, 'shell', 'The Modules tab is a top-level shell page, never a Settings section.');
});

test('module routes use the /modules/<module-id>/<page-id> shape and never collide', () => {
  const withModule = createRouteTable([...builtinRoutes, adjust]);
  assert.equal(withModule.match('/modules/photo-tools/adjust')?.route.viewKey, 'photo-tools.adjust-page');
  assert.deepEqual(withModule.sidebar.filter(entry => entry.group === 'modules').map(entry => entry.path), ['/modules', adjust.path],
    'Module pages follow the Modules tab in its sidebar group.');
  for (const path of ['/modules/photo-tools', '/modules/photo-tools/adjust/more', '/modules/Photo/adjust']) {
    assert.equal(routeDescriptor.safeParse({ ...adjust, path }).success, false, path);
  }
  assert.equal(routeDescriptor.safeParse({ ...adjust, params: [{ name: 'a', kind: 'slug', optional: true }, { name: 'b', kind: 'slug' }] }).success, false,
    'A required parameter cannot follow an optional one.');
  assert.equal(routeDescriptor.safeParse({ ...adjust, params: [{ name: 'a', kind: 'slug' }, { name: 'a', kind: 'slug' }] }).success, false,
    'A repeated name would overwrite an earlier value.');
  assert.equal(routeDescriptor.safeParse({ ...adjust, kind: 'admin' }).success, false);
  assert.throws(() => createRouteTable([...builtinRoutes, adjust, adjust]), /Duplicate route/);
  assert.throws(() => createRouteTable([...builtinRoutes, { path: '/canvas/new', kind: 'workspace', label: 'New' }]), /overlap/,
    'A static page under a parameterized route would shadow a slug.');
  assert.throws(() => createRouteTable([...builtinRoutes, adjust, { path: '/modules', kind: 'workspace', label: 'Modules' }]), /Duplicate route/,
    'No module may claim the Modules tab path.');
});

test('contribution schemas are plain JSON and namespaced', () => {
  const slot = { slotId: 'canvas.inspector', id: 'photo-tools.adjust', order: 10, viewKey: 'photo-tools.adjust-panel' };
  assert.deepEqual(slotContribution.parse(JSON.parse(JSON.stringify(slot))), slot);
  assert.equal(slotContribution.safeParse({ ...slot, id: 'adjust' }).success, false, 'Slot contribution IDs carry their module namespace.');
  assert.equal(slotContribution.safeParse({ ...slot, order: 1.5 }).success, false);
  const snapshot = { revision: 1, routes: table.routes, sidebar: table.sidebar, installed: [], slots: [] };
  assert.deepEqual(registrySnapshot.parse(JSON.parse(JSON.stringify(snapshot))), JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(registrySnapshot.parse({ ...snapshot, sidebar: [] }).sidebar, table.sidebar, 'The routes decide the sidebar.');
});
