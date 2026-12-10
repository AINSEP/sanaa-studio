import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, lazy, type ComponentType, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { builtinRoutes, createRouteTable, type CanvasInspectorContext, type CanvasInspectorPanelProps, type Layer, type SlotContribution } from '@sanaa/contracts';
import { dictionaries } from '../src/i18n.js';
import { ownsKeys } from '../src/pages/canvas-shortcuts.js';
import { selectedImage } from '../src/pages/canvas-slots.js';
import { resolveRoute } from '../src/shell/navigation.js';
import { SlotHost, slotEntries, type PanelViews } from '../src/shell/slots.js';

const slot = (id: string, order: number, viewKey = id): SlotContribution => ({ slotId: 'canvas.inspector', id, order, viewKey, label: id });
const panel = (text: string): ComponentType<CanvasInspectorPanelProps> => () => createElement('p', null, text);
const context: CanvasInspectorContext = {
  t: key => key, invoke: async () => undefined, read: async () => undefined, followJob: () => () => undefined, selectionIds: [], assetUrl: id => '/api/assets/' + id,
};
const render = (contributions: readonly SlotContribution[], views: PanelViews) => renderToStaticMarkup(
  createElement(I18nProvider, { dictionaries, initialLocale: 'en', children: createElement(SlotHost, { slot: 'canvas.inspector', contributions, views, context }) as ReactNode }));

test('inspector contributions render by order, then by ID, and only for this slot with an app-owned view', () => {
  const views = { 'b.panel': panel('B'), 'a.panel': panel('A'), 'c.panel': panel('C'), 'other.panel': panel('Other') };
  const entries = slotEntries('canvas.inspector', [
    slot('c.panel', 20), slot('b.panel', 10), slot('a.panel', 10), slot('unknown.panel', 0),
    { ...slot('other.panel', 0), slotId: 'canvas.toolbar' },
  ], views);
  assert.deepEqual(entries.map(entry => entry.id), ['a.panel', 'b.panel', 'c.panel']);
  const markup = render([slot('c.panel', 20), slot('a.panel', 10)], views);
  assert.ok(markup.indexOf('data-slot-panel="a.panel"') < markup.indexOf('data-slot-panel="c.panel"'));
  assert.match(markup, /class="inspector-section"/);
});

test('a failing panel is contained by its own boundary and the other panels still render', () => {
  const views: PanelViews = { 'bad.panel': () => { throw new Error('Panel failed.'); }, 'good.panel': panel('Good panel') };
  const markup = render([slot('bad.panel', 0), slot('good.panel', 1)], views);
  assert.match(markup, /Good panel/);
  assert.match(markup, /data-slot-panel="bad.panel"/);
});

test('module panel code loads only when an installed module contributes it', () => {
  let loads = 0;
  const views: PanelViews = { 'fixture.panel': lazy(() => { loads++; return new Promise<never>(() => undefined); }) };
  render([], views);
  render([slot('other.panel', 0)], views);
  assert.equal(loads, 0, 'No contribution means the module chunk is never requested.');
  render([slot('fixture.panel', 0)], views);
  assert.equal(loads, 1);
});

test('a module page deep link resolves after install and falls back to the Library once removed', () => {
  const page = { path: '/modules/fixture/overview', kind: 'workspace', label: 'Fixture overview', viewKey: 'fixture.page' } as const;
  const before = createRouteTable(builtinRoutes);
  const installed = createRouteTable([...builtinRoutes, page]);
  assert.deepEqual(resolveRoute({ table: before, path: page.path, ready: false }), { state: 'pending' });
  assert.deepEqual(resolveRoute({ table: before, path: page.path, ready: true }), { state: 'fallback' });
  const match = resolveRoute({ table: installed, path: page.path, ready: true });
  assert.equal(match.state === 'matched' && match.match.route.viewKey, 'fixture.page');
  assert.deepEqual(resolveRoute({ table: before, path: page.path, ready: true }), { state: 'fallback' }, 'After uninstall the page falls back.');
});

test('panels see the single selected image and whether its Library asset is missing', () => {
  const layer = { id: 'layer-1', content: { kind: 'image', assetId: 'asset-1' } } as unknown as Layer;
  const images = [{ id: 'asset-1', mime: 'image/png', probe: { width: 40, height: 30 } }] as never;
  assert.deepEqual(selectedImage({ selection: ['layer-1'], layer, images, links: [{ layerId: 'layer-1', state: 'missing' }] }),
    { layerId: 'layer-1', assetId: 'asset-1', width: 40, height: 30, mime: 'image/png', missing: true });
  assert.equal(selectedImage({ selection: ['layer-1', 'layer-2'], layer, images, links: [] }), undefined);
  assert.equal(selectedImage({ selection: ['layer-1'], layer: { ...layer, content: { kind: 'shape' } } as never, images, links: [] }), undefined);
});

test('canvas shortcuts ignore keys typed anywhere inside a module panel', () => {
  const globals = globalThis as Record<string, unknown>;
  const saved = { Element: globals.Element, HTMLElement: globals.HTMLElement };
  class FakeElement {
    readonly inside: string;
    constructor(inside: string) { this.inside = inside; }
    closest(selector: string) { return selector === this.inside ? this : null; }
  }
  class FakeHtml extends FakeElement { isContentEditable = false; }
  Object.assign(globals, { Element: FakeElement, HTMLElement: FakeHtml });
  try {
    assert.equal(ownsKeys(new FakeHtml('[data-slot-panel]') as never), true);
    assert.equal(ownsKeys(new FakeHtml('none') as never), false);
  } finally {
    Object.assign(globals, saved);
  }
});
