import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { deferred } from '../../../development/test-support/deferred.js';
import { type CanvasDocument, exampleId } from '@sanaa/contracts';
import { useInteraction } from '../src/pages/canvas-edit-model.js';
import { useCanvasDocuments } from '../src/pages/canvas-documents.js';
import { useCanvas } from '../src/pages/canvas-model.js';
import { createApi } from '../src/shared/api.js';
import { usePageContext, useTools } from '../src/shared/hooks.js';
import { startStudioTab } from '../src/shared/studio-tab.js';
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
  let focused = false;
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible', hasFocus: () => focused });
  const window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {}, document, navigator: {} });
  Object.defineProperty(window, 'localStorage', { get: () => globalThis.localStorage });
  Object.assign(globalThis, { window, document });
  context.after(() => { Reflect.deleteProperty(globalThis, 'window'); Reflect.deleteProperty(globalThis, 'document'); });
  return { window, document, focus(value: boolean) {
    focused = value;
    window.dispatchEvent(new Event(value ? 'focus' : 'blur'));
  } };
}

test('brand applies to the shown selection while the focus claim is pending', async context => {
  const tab = browser(context);
  const claim = deferred<Response>();
  const otherSelection = [id(5)];
  let painted: string[] = [];
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    switch (id) {
      case 'canvas.document.list': return ok([drawing]);
      case 'canvas.state.get': return ok(drawing);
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
  startStudioTab();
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
    tab.document.dispatchEvent(new Event('visibilitychange'));
    selected = id(5);
    hook.rerender();
    await hook.settle();
    tab.focus(true);
    await hook.settle();
    assert.deepEqual(published, [id(4), id(4), id(4)]);
    tab.document.visibilityState = 'visible';
    tab.document.dispatchEvent(new Event('visibilitychange'));
    await hook.settle();
    assert.deepEqual(published, [id(4), id(4), id(4), id(5)]);
  } finally { hook.unmount(); await hook.settle(); }
});

test('the last used tab reports while another app has focus, and a tab beside it does not', async context => {
  const tab = browser(context);
  const stored = new Map<string, string>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  } });
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  startStudioTab();
  const storageChanged = () => tab.window.dispatchEvent(Object.assign(new Event('storage'), { key: null }));
  const published: string[] = [];
  const api = createApi(async (_path, request) => {
    published.push(JSON.parse(String(request?.body)).input.layerId);
    return ok(null);
  });
  let selected = id(4);
  const hook = runHook(() => usePageContext({ api, route: '/canvas', selected: [selected], visible: [], scope: { layerId: selected } }));
  const select = async (next: string) => { selected = next; hook.rerender(); await hook.settle(); };
  try {
    tab.focus(true);
    tab.focus(false);
    await select(id(5));
    assert.equal(published.at(-1), id(5));
    for (const key of stored.keys()) stored.set(key, 'another tab');
    storageChanged();
    await select(id(6));
    assert.equal(published.at(-1), id(5));
    stored.clear();
    storageChanged();
    await select(id(7));
    assert.equal(published.at(-1), id(7));
  } finally { hook.unmount(); await hook.settle(); }
});

test('a new drawing opens from the list, and deleting it opens the next drawing', async context => {
  browser(context);
  let drawings: CanvasDocument[] = [];
  let deleted = false;
  const next = { ...drawing, id: id(7), slug: 'next' };
  let lists = 0;
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    if (id === 'canvas.document.list') { lists++; return ok(drawings); }
    if (input.documentId === next.id) return ok(next);
    return deleted ? Response.json({ ok: false, code: 'not_found', message: 'Canvas document not found.' }) : ok(drawing);
  });
  let poll = 0;
  const hook = runHook(() => useCanvasDocuments(useTools(api, translate), {}, poll));
  const tick = async () => { poll++; hook.rerender(); await hook.settle(); };
  const openId = () => hook.current.doc?.id;
  try {
    await hook.settle();
    assert.equal(openId(), undefined);
    drawings = [drawing, next];
    await tick();
    assert.equal(openId(), drawing.id);
    const read = lists;
    await tick();
    await tick();
    assert.ok(lists <= read + 1, 'The timer kept reading the list.');
    // The state read can report the deletion before the list catches up.
    deleted = true;
    await tick();
    assert.equal(openId(), next.id);
    assert.deepEqual(hook.current.documents.map(item => item.id), [next.id]);
  } finally { hook.unmount(); await hook.settle(); }
});

test('a Canvas edit replaces a slow read, while a poll waits for the replacement', async context => {
  browser(context);
  context.mock.timers.enable({ apis: ['setInterval'] });
  const reads = [deferred<Response>(), deferred<Response>()];
  let lists = 0;
  const api = createApi(async (_path, request) => {
    const { id } = JSON.parse(String(request?.body));
    if (id === 'canvas.document.list') return reads[lists++]?.promise ?? ok([drawing]);
    if (id === 'canvas.state.get') return ok(drawing);
    return ok(null);
  });
  const hook = runHook(() => {
    const session = useTools(api, translate);
    return { model: useCanvas(session, { useTHook: translate }), refresh: session.refresh };
  });
  const advance = async (ms: number) => { context.mock.timers.tick(ms); await hook.settle(); };
  try {
    await hook.settle();
    assert.equal(lists, 1);
    await advance(2000);
    hook.current.refresh();
    await hook.settle();
    assert.equal(lists, 2);
    await advance(2000);
    assert.equal(lists, 2);
    await advance(1000);
    reads[0]!.resolve(ok([{ ...drawing, id: id(7) }]));
    await hook.settle();
    assert.deepEqual(hook.current.model.documents, []);
    reads[1]!.resolve(ok([drawing]));
    await hook.settle();
    assert.equal(hook.current.model.doc?.id, drawing.id);
  } finally { hook.unmount(); await hook.settle(); }
});

test('canvas offers every Library image and notices swaps and renames on a poll', async context => {
  browser(context);
  context.mock.timers.enable({ apis: ['setInterval'] });
  const photo = (n: number) => ({ id: '30000000-0000-4000-8000-' + String(n).padStart(12, '0'), name: 'Photo ' + n, blob: 'a'.repeat(64),
    mime: 'image/png', bytes: 1, folderId: null, trashedAt: null, createdAt: n, probe: {}, provenance: null });
  const photos = Array.from({ length: 101 }, (_, index) => photo(index));
  let lists = 0;
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    switch (id) {
      case 'library.list':
        lists++;
        return ok(input.after ? { items: photos.slice(100) } : { items: photos.slice(0, 100), next: photos[99]!.id });
      case 'canvas.document.list': return ok([drawing]);
      case 'canvas.state.get': return ok(drawing);
      case 'canvas.interaction.get': return ok(interaction);
      default: return ok([]);
    }
  });
  const hook = runHook(() => {
    const session = useTools(api, translate);
    return { model: useCanvas(session, { useTHook: translate }), refresh: session.refresh };
  });
  const poll = async () => { context.mock.timers.tick(4000); await hook.settle(); };
  const images = () => hook.current.model.images;
  try {
    await hook.settle();
    await hook.settle();
    assert.equal(images().length, 101);
    assert.equal(lists, 2, 'The two pages should each be read once.');
    hook.current.refresh();
    await hook.settle();
    assert.equal(lists, 2);
    photos.splice(100, 1, photo(101));
    await poll();
    assert.deepEqual(images().map(image => image.id), photos.map(photo => photo.id));
    photos[0]!.name = 'Renamed photo';
    photos.push(photo(102));
    await poll();
    assert.equal(images()[0]?.name, 'Renamed photo');
    assert.equal(images().length, 102);
  } finally { hook.unmount(); await hook.settle(); }
});

test('a focus claim is cancelled on blur and board change, and a failed claim retries once', async context => {
  const tab = browser(context);
  const claims: { artboardId: string; signal?: AbortSignal | null; reply: (value: Response) => void }[] = [];
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    if (id !== 'canvas.interaction.set') return ok(interaction);
    const { promise, resolve } = deferred<Response>();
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

function interactionRequests(apiCall: string, pending: ReturnType<typeof deferred<Response>>[]) {
  const api = createApi(async (_path, request) => {
    const { id } = JSON.parse(String(request?.body));
    if (id !== apiCall) return ok(null);
    const requestReply = deferred<Response>();
    pending.push(requestReply);
    return requestReply.promise;
  });
  return api;
}

test('a selection read slower than the poll still shows, and an older answer cannot replace it', async () => {
  const reads: ReturnType<typeof deferred<Response>>[] = [];
  const api = interactionRequests('canvas.interaction.get', reads);
  let stamp = 0;
  const hook = runHook(() => useInteraction({ ...useTools(api, translate), stamp },
    { documentId: drawing.id, artboardId: id(3) }));
  const zoom = (value: number) => ok({ ...interaction, viewport: { x: 0, y: 0, zoom: value } });
  const poll = async () => { stamp++; hook.rerender(); await hook.settle(); };
  try {
    await hook.settle();
    await poll();
    await poll();
    assert.equal(reads.length, 3);
    reads[1]!.resolve(zoom(2));
    await hook.settle();
    assert.equal(hook.current.interaction.viewport.zoom, 2);
    reads[0]!.resolve(zoom(3));
    await hook.settle();
    assert.equal(hook.current.interaction.viewport.zoom, 2);
  } finally { hook.unmount(); await hook.settle(); }
});

test('a confirmed zoom survives stale poll replies until a later-started read arrives', async () => {
  const reads: ReturnType<typeof deferred<Response>>[] = [];
  const api = interactionRequests('canvas.interaction.get', reads);
  const write = deferred<unknown>();
  const invoke = async () => write.promise;
  let stamp = 0;
  const hook = runHook(() => useInteraction({ ...useTools(api, translate), stamp, invoke },
    { documentId: drawing.id, artboardId: id(3) }));
  const zoomed = { ...interaction, viewport: { x: 0, y: 0, zoom: 2 } };
  try {
    await hook.settle();
    reads[0]!.resolve(ok(interaction));
    await hook.settle();
    const saved = hook.current.setInteraction({ viewport: zoomed.viewport });
    stamp++;
    hook.rerender();
    await hook.settle();
    stamp++;
    hook.rerender();
    await hook.settle();
    write.resolve(zoomed);
    await saved;
    assert.equal(reads.length, 1, 'Polling skips pending writes.');
    await hook.settle();
    assert.equal(hook.current.interaction.viewport.zoom, 2);
    stamp++;
    hook.rerender();
    await hook.settle();
    reads.at(-1)!.resolve(ok({ ...zoomed, viewport: { x: 0, y: 0, zoom: 3 } }));
    await hook.settle();
    assert.equal(hook.current.interaction.viewport.zoom, 3);
  } finally { hook.unmount(); await hook.settle(); }
});

for (const first of ['marquee', 'failed Shift-click'] as const) {
  test('a Shift-click uses the confirmed selection after a ' + first, async context => {
    browser(context);
    const writes: { tool: string; selection?: string[] }[] = [];
    const reply = deferred<Response>();
    let selection = interaction.selection;
    const api = createApi(async (_path, request) => {
      const { id, input } = JSON.parse(String(request?.body));
      if (id === 'canvas.document.list') return ok([drawing]);
      if (id === 'canvas.state.get') return ok(drawing);
      if (id === 'canvas.interaction.get') return ok({ ...interaction, selection });
      if (id !== 'canvas.interaction.set' && id !== 'canvas.interaction.marquee') return ok([]);
      writes.push({ tool: id, selection: input.selection });
      if (writes.length === 1) return reply.promise;
      selection = input.selection;
      return ok({ ...interaction, selection });
    });
    const hook = runHook(() => useCanvas(useTools(api, translate), { useTHook: translate }));
    try {
      await hook.settle();
      const older = first === 'marquee'
        ? hook.current.gesture({ kind: 'marquee', box: { x: 0, y: 0, width: 1, height: 1 }, additive: false })
        : hook.current.selectLayer(id(4), true);
      const newer = hook.current.gesture({ kind: 'pick', id: id(5), toggle: true });
      await hook.settle();
      const confirmed = first === 'marquee' ? [] : [id(4)];
      assert.deepEqual(writes, [first === 'marquee'
        ? { tool: 'canvas.interaction.marquee', selection: undefined }
        : { tool: 'canvas.interaction.set', selection: [] }]);
      selection = confirmed;
      reply.resolve(first === 'marquee' ? ok({ ...interaction, selection })
        : Response.json({ ok: false, code: 'conflict', message: 'Selection changed.' }));
      assert.equal(await older, first === 'marquee');
      assert.equal(await newer, true);
      await hook.settle();
      assert.deepEqual(writes[1], { tool: 'canvas.interaction.set', selection: [...confirmed, id(5)] });
      assert.deepEqual(hook.current.interaction.selection, [...confirmed, id(5)]);
      await hook.current.selectLayer(id(4), true);
      await hook.settle();
      assert.deepEqual(hook.current.interaction.selection, first === 'marquee' ? [id(5), id(4)] : [id(5)]);
    } finally { hook.unmount(); await hook.settle(); }
  });
}

test('a waiting camera replaces intermediate positions and survives older replies', async () => {
  const reads: ReturnType<typeof deferred<Response>>[] = [];
  const api = interactionRequests('canvas.interaction.get', reads);
  const writes: { zoom: number; reply: ReturnType<typeof deferred<unknown>> }[] = [];
  const invoke = async (_tool: string, input: unknown) => {
    const viewport = (input as typeof interaction).viewport;
    const reply = deferred<unknown>();
    writes.push({ zoom: viewport.zoom, reply });
    return reply.promise;
  };
  const hook = runHook(() => useInteraction({ ...useTools(api, translate), invoke }, { documentId: drawing.id, artboardId: id(3) }));
  const viewport = (zoom: number) => ({ ...interaction.viewport, zoom });
  const camera = (zoom: number) => hook.current.setInteraction({ viewport: viewport(zoom) });
  try {
    await hook.settle();
    const first = camera(2);
    await hook.settle();
    const middle = camera(3);
    const last = camera(4);
    reads[0]!.resolve(ok(interaction));
    await hook.settle();
    assert.deepEqual(writes.map(write => write.zoom), [2]);
    assert.equal(hook.current.interaction.viewport.zoom, 4);
    assert.deepEqual(hook.current.interaction.selection, []);
    writes[0]!.reply.resolve({ ...interaction, viewport: viewport(2) });
    await first;
    await hook.settle();
    assert.deepEqual(writes.map(write => write.zoom), [2, 4]);
    assert.equal(hook.current.interaction.viewport.zoom, 4);
    assert.deepEqual(hook.current.interaction.selection, interaction.selection);
    writes[1]!.reply.resolve({ ...interaction, viewport: viewport(4) });
    await Promise.all([middle, last]);
    await hook.settle();
    assert.equal(hook.current.interaction.viewport.zoom, 4);
  } finally { hook.unmount(); await hook.settle(); }
});

test('a canvas named in the address stays open beyond the first document page', async context => {
  browser(context);
  const firstPage = Array.from({ length: 50 }, (_, index) => ({
    ...drawing, id: '10000000-0000-4000-8000-' + String(index).padStart(12, '0'), slug: 'other-' + index,
  }));
  const wanted = { ...drawing, id: '20000000-0000-4000-8000-000000000000' };
  let listed = true;
  let deleted = false;
  const api = createApi(async (_path, request) => {
    const { id, input } = JSON.parse(String(request?.body));
    if (id === 'canvas.document.list') return ok(input.after ? listed ? [wanted] : [] : firstPage);
    if (id === 'canvas.state.get') {
      assert.equal(input.documentId, wanted.id);
      return deleted ? Response.json({ ok: false, code: 'not_found', message: 'Canvas document not found.' }) : ok(wanted);
    }
    if (id === 'canvas.interaction.get') return ok(interaction);
    return ok([]);
  });
  const hook = runHook(() => {
    const session = useTools(api, translate);
    return { model: useCanvas(session, { slug: wanted.slug, useTHook: translate }), refresh: session.refresh };
  });
  try {
    await hook.settle();
    assert.equal(hook.current.model.doc?.id, wanted.id);
    assert.equal(hook.current.model.documents.length, 51);
    listed = false;
    hook.current.refresh();
    await hook.settle();
    assert.equal(hook.current.model.doc?.id, wanted.id);
    deleted = true;
    hook.current.refresh();
    await hook.settle();
    assert.equal(hook.current.model.doc, undefined);
  } finally { hook.unmount(); await hook.settle(); }
});

test('canvas polls the clipboard and open board, while history follows revisions', async context => {
  browser(context);
  context.mock.timers.enable({ apis: ['setInterval'] });
  const doc = structuredClone(drawing);
  doc.pages[0]!.artboards[0]!.layers[0]!.content = { kind: 'image', assetId: id(8) };
  const calls: string[] = [];
  const history = { undo: [], redo: [], limit: 50 };
  let clipboardCount = 0;
  const api = createApi(async (_path, request) => {
    const { id } = JSON.parse(String(request?.body));
    calls.push(id);
    switch (id) {
      case 'canvas.document.list': return ok([doc]);
      case 'canvas.state.get': return ok(doc);
      case 'canvas.interaction.get': return ok(interaction);
      case 'canvas.history.list': return ok(history);
      case 'canvas.clipboard.get': return ok({ count: clipboardCount });
      case 'canvas.layers.nudge': doc.revision++; return ok(doc);
      default: return ok([]);
    }
  });
  const hook = runHook(() => useCanvas(useTools(api, translate), { useTHook: translate }));
  const poll = async () => {
    context.mock.timers.tick(4000);
    await hook.settle();
  };
  try {
    await hook.settle();
    assert.deepEqual(hook.current.history, history);
    assert.equal(hook.current.clipboard?.count, 0);
    calls.length = 0;
    clipboardCount = 1;
    await poll();
    assert.equal(hook.current.clipboard?.count, 1);
    assert.deepEqual(calls.sort(), ['canvas.clipboard.get', 'canvas.interaction.get', 'canvas.media.links', 'canvas.state.get', 'library.list']);
    calls.length = 0;
    doc.revision++;
    await poll();
    assert.equal(hook.current.doc?.revision, 1);
    assert.equal(calls.filter(id => id === 'canvas.history.list').length, 1);
    calls.length = 0;
    await hook.current.nudge(1, 0);
    await hook.settle();
    assert.equal(hook.current.doc?.revision, 2);
    assert.equal(calls.filter(id => id === 'canvas.history.list').length, 1);
  } finally { hook.unmount(); await hook.settle(); }
});

for (const success of [true, false]) {
  test('selection-dependent edits keep their queue position when selection ' + (success ? 'saves' : 'fails'), async context => {
    browser(context);
    const reply = deferred<Response>();
    const edits: { tool: string; ids?: string[] }[] = [];
    const api = createApi(async (_path, request) => {
      const { id, input } = JSON.parse(String(request?.body));
      if (id === 'canvas.document.list') return ok([drawing]);
      if (id === 'canvas.state.get') return ok(drawing);
      if (id === 'canvas.interaction.get') return ok(interaction);
      if (id === 'canvas.interaction.set') return reply.promise;
      if (id === 'canvas.layers.delete' || id === 'canvas.layer.text') {
        edits.push({ tool: id, ids: input.ids });
        return ok({ ...drawing, revision: input.revision + 1 });
      }
      return ok([]);
    });
    const hook = runHook(() => useCanvas(useTools(api, translate), { useTHook: translate }));
    try {
      await hook.settle();
      const selected = hook.current.selectLayer(id(5));
      const remove = hook.current.remove();
      const edit = hook.current.gesture({ kind: 'text', id: id(4), text: 'Title' });
      await hook.settle();
      assert.deepEqual(edits, []);
      reply.resolve(success ? ok({ ...interaction, selection: [id(5)] })
        : Response.json({ ok: false, code: 'conflict', message: 'Selection changed.' }));
      await Promise.all([selected, remove, edit]);
      assert.deepEqual(edits, [...(success ? [{ tool: 'canvas.layers.delete', ids: [id(5)] }] : []),
        { tool: 'canvas.layer.text', ids: undefined }]);
    } finally { hook.unmount(); await hook.settle(); }
  });
}
