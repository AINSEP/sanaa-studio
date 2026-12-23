import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { type CanvasDocument, exampleId } from '@sanaa/contracts';
import { useInteraction } from '../src/pages/canvas-edit-model.js';
import { useCanvas } from '../src/pages/canvas-model.js';
import { createApi } from '../src/shared/api.js';
import { usePageContext, useTools } from '../src/shared/hooks.js';
import { runHook } from './run-hook.js';

const id = (n: number) => exampleId.slice(0, -1) + n;
const drawing: CanvasDocument = { id: id(1), slug: 'drawing', name: 'Drawing', revision: 0, pages: [{
  id: id(2), name: 'Page', artboards: [{ id: id(3), name: 'Board', width: 640, height: 480,
    layers: [id(4), id(5)].map(id => ({ id, name: 'Shape', parentId: null, rotation: 0,
      bounds: { x: 0, y: 0, width: 0.25, height: 0.25 }, content: { kind: 'shape', shape: 'rectangle', color: '#000000' } })),
  }],
}] };
const interaction = { selection: [id(4)], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' as const };
const translate = () => (key: string) => key;
const ok = (value: unknown) => Response.json({ ok: true, value });

function browser(context: TestContext) {
  const window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  let focused = false;
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible', hasFocus: () => focused });
  Object.assign(globalThis, { window, document });
  context.after(() => { Reflect.deleteProperty(globalThis, 'window'); Reflect.deleteProperty(globalThis, 'document'); });
  return { window, document, focus(value: boolean) {
    focused = value;
    window.dispatchEvent(new Event(value ? 'focus' : 'blur'));
  } };
}

test('brand applies to the shown selection while the focus claim is pending', async context => {
  const tab = browser(context);
  const claim = Promise.withResolvers<Response>();
  const otherSelection = [id(5)];
  let painted: string[] = [];
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    switch (id) {
      case 'canvas.document.list': return ok([drawing]);
      case 'canvas.interaction.get': return ok(interaction);
      case 'canvas.interaction.set': return claim.promise;
      case 'brand.apply_to_canvas':
        painted = input.layerIds ?? otherSelection;
        return ok({ ...drawing, revision: 1 });
      default: return ok([]);
    }
  });
  const hook = runHook(() => useCanvas(useTools(api, translate), { useTHook: translate }));
  try {
    await hook.settle();
    assert.deepEqual(hook.current.interaction.selection, interaction.selection);
    tab.focus(true);
    const form = new FormData();
    form.set('brandId', id(6));
    form.set('colorName', 'Accent');
    await hook.current.applyBrand(form);
    assert.deepEqual(painted, [id(4)]);
  } finally {
    claim.resolve(ok(interaction));
    hook.unmount();
    await hook.settle();
  }
});

test('page context publishes on return and ignores background changes', async context => {
  const tab = browser(context);
  const published: string[] = [];
  const api = createApi(async (_path, request) => {
    const { input } = JSON.parse(String(request?.body));
    published.push(input.layerId);
    return ok(null);
  });
  let selected = id(4);
  const hook = runHook(() => usePageContext({ api, route: '/canvas', selected: [selected],
    visible: [id(4), id(5)], scope: { layerId: selected } }));
  try {
    await hook.settle();
    tab.focus(true);
    await hook.settle();
    tab.focus(false);
    tab.focus(true);
    await hook.settle();
    tab.focus(false);
    tab.document.visibilityState = 'hidden';
    selected = id(5);
    hook.rerender();
    await hook.settle();
    tab.focus(true);
    await hook.settle();
    assert.deepEqual(published, [id(4), id(4)]);
    tab.document.visibilityState = 'visible';
    tab.document.dispatchEvent(new Event('visibilitychange'));
    await hook.settle();
    assert.deepEqual(published, [id(4), id(4), id(5)]);
  } finally { hook.unmount(); await hook.settle(); }
});

test('a focus claim is cancelled on blur and board change, and a failed claim retries once', async context => {
  const tab = browser(context);
  const claims: { artboardId: string; signal?: AbortSignal | null; reply: (value: Response) => void }[] = [];
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    if (id !== 'canvas.interaction.set') return ok(interaction);
    const { promise, resolve } = Promise.withResolvers<Response>();
    claims.push({ artboardId: input.artboardId, signal: request?.signal, reply: resolve });
    return promise;
  });
  let artboardId = id(3);
  const hook = runHook(() => useInteraction(useTools(api, translate), { documentId: drawing.id, artboardId }));
  try {
    tab.focus(true);
    tab.focus(false);
    assert.equal(claims[0]?.signal?.aborted, true);
    claims[0]!.reply(Response.error());
    tab.focus(true);
    await hook.settle();
    assert.equal(claims.length, 2);
    artboardId = id(7);
    hook.rerender();
    await hook.settle();
    assert.equal(claims[1]?.signal?.aborted, true);
    assert.equal(claims[2]?.artboardId, artboardId);
    claims[2]!.reply(Response.error());
    await hook.settle();
    assert.equal(claims[3]?.artboardId, artboardId);
    claims[3]!.reply(Response.error());
    await hook.settle();
    assert.equal(claims.length, 4);
  } finally { hook.unmount(); await hook.settle(); }
});
