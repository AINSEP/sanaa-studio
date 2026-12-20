import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { moduleManifest, type Invocation, type ModuleServices } from '@sanaa/contracts';
import { fixtureManifest, fixtureModule } from '../index.js';

test('the fixture manifest is plain JSON that satisfies the module contract', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(fixtureManifest)), fixtureManifest);
  const manifest = moduleManifest.parse(fixtureManifest);
  assert.deepEqual(manifest.routes.map(route => route.path), ['/modules/fixture/overview']);
  assert.deepEqual(manifest.slots.map(slot => [slot.slotId, slot.id]), [['canvas.inspector', 'fixture.selection']]);
});

test('the fixture contributes exactly its declared read-only tool', async () => {
  const contribution = fixtureModule.contribute({ signal: new AbortController().signal, services: {} as ModuleServices });
  assert.deepEqual(contribution.tools.map(tool => tool.id), fixtureManifest.tools);
  const [inspect] = contribution.tools;
  assert.equal(inspect?.risk, 'read');
  assert.deepEqual(await inspect?.execute({ selectionIds: [randomUUID(), randomUUID()] }, { caller: 'owner' } as Invocation), { count: 2 });
  await assert.rejects(async () => inspect?.execute({ selectionIds: Array.from({ length: 21 }, () => randomUUID()) }, { caller: 'owner' } as Invocation));
});

test('the module contract rejects pages, panels and tools outside the module namespace', () => {
  const bad = (patch: object) => moduleManifest.safeParse({ ...fixtureManifest, ...patch }).success;
  assert.equal(bad({ routes: [{ path: '/modules/other/overview', kind: 'workspace', label: 'Other', viewKey: 'fixture.page' }] }), false);
  assert.equal(bad({ slots: [{ slotId: 'canvas.inspector', id: 'other.panel', order: 0, viewKey: 'fixture.panel' }] }), false);
  assert.equal(bad({ tools: ['library.list'] }), false);
  assert.equal(bad({ routes: [{ path: '/modules/fixture/overview', kind: 'workspace', label: 'Overview', viewKey: 'fixture.page',
    sidebar: { group: 'workspace', order: 1, icon: 'flask-line' } }] }), false);
});

test('module manifest ignores new fields on a module and its contributions', () => {
  const manifest = { ...fixtureManifest, purpose: 'A fixture',
    routes: fixtureManifest.routes.map(route => ({ ...route, metadata: {}, sidebar: { ...route.sidebar, priority: 1 } })),
    slots: fixtureManifest.slots.map(slot => ({ ...slot, metadata: {} })) };
  assert.deepEqual(moduleManifest.parse(manifest), fixtureManifest);
});
