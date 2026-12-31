import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@jini-ai/ui';
import { dictionaries } from '../src/i18n.js';
import { canvasMenus, CanvasPage, headingItems } from '../src/pages/CanvasPage.js';
import { libraryMenus, LibraryPage } from '../src/pages/LibraryPage.js';
import { MediaViewer } from '../src/pages/library-viewer.js';
import { useLibrary } from '../src/pages/library-model.js';
import { projectFileMenu } from '../src/pages/ProjectPanel.js';
import { historyMenu } from '../src/pages/ProjectTimeline.js';
import { ReadyVideo, useVideoTab } from '../src/pages/VideoPage.js';
import { createApi } from '../src/shared/api.js';
import { droppedItems, fitHeading } from '../src/shell/HeadingMore.js';
import type { MenuItem } from '../src/shell/menus.js';
import { createSlotStore, PageActive, PageSlotsProvider, useControlsPresence, useRightColumn } from '../src/shell/page-slots.js';
import { runHook } from './run-hook.js';

const noop = () => undefined;
const t = (key: string, vars?: Record<string, string | number>) => key.replace('{preset}', String(vars?.preset ?? '')).replace('{name}', String(vars?.name ?? ''));
const show = (items: readonly MenuItem[]) => items.map(item => item.label + (item.disabled ? ' (off)' : ''));

/** A heading `room` wide holding parts of the given widths; hidden parts take none. */
function heading(room: number, widths: Record<string, number>) {
  const part = (width: number) => {
    const attributes = new Set<string>();
    return { attributes, width: () => attributes.has('data-dropped') ? 0 : width,
      setAttribute: (name: string) => attributes.add(name), removeAttribute: (name: string) => attributes.delete(name) };
  };
  const parts = Object.fromEntries(Object.entries(widths).map(([name, width]) => [name, part(width)]));
  const more = { hidden: true };
  const header = {
    clientWidth: room,
    get scrollWidth() { return Object.values(parts).reduce((sum, item) => sum + item.width(), more.hidden ? 0 : 20); },
    querySelector: (selector: string) => parts[/"(.*)"/.exec(selector)![1]!] ?? null,
  };
  return { header: header as unknown as HTMLElement, more: more as unknown as HTMLElement };
}

test('the heading drops controls in order, only until the rest and More fit', () => {
  const widths = { resize: 100, svg: 150, create: 100, png: 150 };
  const names = ['resize', 'svg', 'create', 'png'];
  const wide = heading(500, widths);
  assert.deepEqual(fitHeading(wide.header, wide.more, names), []);
  assert.equal(wide.more.hidden, true);
  const narrow = heading(300, widths);
  assert.deepEqual(fitHeading(narrow.header, narrow.more, names), ['resize', 'svg']);
  assert.equal(narrow.more.hidden, false);
  const items = [{ id: 'a', counterpart: 'resize', label: 'A', run: noop }, { id: 'svg', label: 'S', run: noop }, { id: 'png', label: 'P', run: noop }];
  assert.deepEqual(droppedItems(items, ['resize', 'svg']).map(item => item.id), ['a', 'svg']);
});

const canvasModel = (extra: object = {}) => ({
  t, board: { id: 'b' }, history: { undo: [1], redo: [] }, clipboard: { count: 0 }, interaction: { selection: ['layer'] }, ...extra,
}) as unknown as Parameters<typeof canvasMenus>[0];

test('Canvas offers its File and Edit actions with their real state, and its heading gives way in order', () => {
  const menus = canvasMenus(canvasModel(), noop);
  assert.deepEqual(show(menus.file), ['New canvas…', 'Export PNG to Library', 'Export SVG to Library',
    'Resize copy: Instagram square', 'Resize copy: Instagram portrait', 'Resize copy: Story', 'Resize copy: YouTube']);
  assert.deepEqual(show(menus.edit), ['Undo', 'Redo (off)', 'Copy', 'Paste (off)', 'Duplicate', 'Delete']);
  assert.deepEqual(headingItems(menus.file).map(item => item.counterpart ?? item.id),
    ['canvas.resize', 'canvas.resize', 'canvas.resize', 'canvas.resize', 'canvas.export-svg', 'canvas.new', 'canvas.export-png']);
  const empty = canvasMenus(canvasModel({ board: undefined, history: undefined, interaction: { selection: [] } }), noop);
  assert.ok(empty.file.slice(1).every(item => item.disabled));
  assert.equal(empty.file[0]!.disabled, undefined);
  assert.ok(empty.edit.every(item => item.disabled));
});

test('layers and properties are page controls', () => {
  const board = { id: 'b', name: 'Artboard', width: 1280, height: 720, layers: [] };
  const model = canvasModel({ board, boards: [board], doc: { id: 'd', name: 'Poster', revision: 0 }, documents: [], images: [], links: [],
    failures: [], status: 'saved', interaction: { selection: [] } });
  const html = renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en', children: createElement(CanvasPage, {
    session: {} as never, engines: { konva: () => null, excalidraw: () => null }, useCanvasHook: () => model, useInspectorContextHook: () => ({}) as never,
    useTypographyHook: () => ({ fonts: [], failures: [], outlines: {}, brand: undefined }) as never,
  }) }));
  const controls = html.slice(html.indexOf('<aside class="page-controls" aria-label="Layers and properties">'));
  for (const part of ['New layer', 'Add layer', 'Properties', 'Import SVG', 'Add artboard']) assert.ok(controls.includes(part), part);
  for (const handle of ['canvas-export-png', 'canvas-export-svg', 'canvas-resize-story']) assert.ok(html.includes(handle), handle);
});

const picture = { id: 'one', name: 'Poster.psd', mime: 'image/vnd.adobe.photoshop', bytes: 2048, probe: {}, provenance: null };
const libraryModel = (extra: object = {}) => ({
  t, tab: 'all', trash: false, counts: undefined, assets: { items: [picture] }, folders: [], failures: [], selected: undefined, ...extra,
}) as unknown as ReturnType<typeof useLibrary>;

test('Media menus follow the selection and the Trash tab', () => {
  const run = { browse: noop, newFolder: noop };
  const idle = libraryMenus(libraryModel(), run);
  assert.deepEqual(show(idle.file), ['Import media…', 'New folder…']);
  assert.equal(idle.file[0]!.id, 'library.import');
  assert.deepEqual(show(idle.edit), ['Move to Trash (off)']);
  assert.deepEqual(show(libraryMenus(libraryModel({ selected: 'one' }), run).edit), ['Move to Trash']);
  const trash = libraryMenus(libraryModel({ trash: true, selected: 'one' }), run);
  assert.deepEqual(show(trash.file), ['Import media… (off)', 'New folder… (off)']);
  assert.deepEqual(show(trash.edit), ['Restore asset']);
});

const media = (model: ReturnType<typeof useLibrary>) => renderToStaticMarkup(createElement(I18nProvider, {
  dictionaries, initialLocale: 'en', children: createElement(LibraryPage, { session: {} as never, useLibraryHook: () => model }) as ReactNode,
}));

test('item details are page controls, and a PSD is called PSD', () => {
  const idle = media(libraryModel());
  assert.match(idle, /<aside class="page-controls" aria-label="Item details"><p class="muted">Select an item to see its details here\./);
  assert.match(idle, /<small>PSD · 2 KiB<\/small>/);
  assert.match(idle, /role="search"/);
  const chosen = media(libraryModel({ selected: 'one' }));
  const controls = chosen.slice(chosen.indexOf('<aside'));
  for (const button of ['Rename asset', 'Move asset', 'Move to Trash']) assert.ok(controls.includes('>' + button + '</button>'), button);
});

/** The elements a page asks for, opening the grid's own components, none of which keeps state. */
function elements(node: ReactNode): ReactElement<Record<string, any>>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Record<string, any>>(node)) return [];
  const { type, props } = node;
  if (typeof type === 'function' && ['AssetGrid', 'MediaResults', 'AssetCard'].includes(type.name)) {
    return elements((type as (given: object) => ReactNode)(props));
  }
  return [node, ...elements(props.children)];
}

test('one click on a picture opens and selects it, leaving the chat; its Details button shows its details', async context => {
  const picked: string[] = [];
  const model = libraryModel({ selected: 'one', select: (id: string) => picked.push(id) });
  const store = createSlotStore();
  const window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  Object.assign(globalThis, { window });
  const hook = runHook(() => {
    useControlsPresence(true);
    return { column: useRightColumn(), page: LibraryPage({ session: {} as never, useLibraryHook: () => model }) };
  }, probe => createElement(PageSlotsProvider, { store, children: probe as ReactNode }));
  context.after(() => hook.unmount());
  await hook.settle();
  const find = (name: string, value: string) => elements(hook.current.page).find(element => element.props[name] === value)!.props;

  const viewer = () => elements(hook.current.page).find(element => element.type === MediaViewer)?.props;
  assert.equal(viewer(), undefined);
  find('className', 'media-card').onClick();
  await hook.settle();
  assert.equal(viewer()?.asset, picture);
  viewer()!.onClose();
  await hook.settle();
  assert.equal(viewer(), undefined);
  assert.equal(hook.current.column.side, 'ai');

  hook.current.column.close();
  await hook.settle();
  picked.length = 0;
  find('agentHandle', 'library-details-one').onPress();
  await hook.settle();
  assert.equal(hook.current.column.side, 'controls');
  assert.equal(hook.current.column.open, true, 'a narrow window shows the column');
  assert.deepEqual(picked, ['one']);
  assert.equal(viewer(), undefined, 'details do not open the file');
});

test('every file has a Details button beside its card, chosen or not, in Trash too', () => {
  for (const trash of [false, true]) {
    const html = media(libraryModel({ trash }));
    assert.match(html, /<\/small><\/button><button[^>]*aria-label="Details of Poster\.psd"/);
  }
});

const clip = { id: 'two', name: 'Clip.mp4', mime: 'video/mp4', bytes: 2048, probe: {}, provenance: null };
const sound = { ...clip, id: 'three', name: 'Theme.mp3', mime: 'audio/mpeg' };
const captions = { ...clip, id: 'four', name: 'Captions.srt', mime: 'application/x-subrip' };

test('a card says it opens a window only when there is something to show, and a video is marked', () => {
  const card = (file: object, extra: object = {}) => media(libraryModel({ assets: { items: [file] }, ...extra }));
  for (const file of [picture, clip, sound]) assert.match(card(file), /class="media-card"[^>]*aria-haspopup="dialog"/);
  assert.doesNotMatch(card(captions), /aria-haspopup="dialog"/);
  assert.doesNotMatch(card(clip, { trash: true }), /aria-haspopup="dialog"|media-play-mark/);
  assert.match(card(clip), /class="media-play-mark" aria-hidden="true"/);
  assert.doesNotMatch(card(picture), /media-play-mark/);
});

test('the column plays a chosen video with the browser controls, without starting it', () => {
  const html = media(libraryModel({ assets: { items: [clip] }, selected: 'two' }));
  const player = /<video[^>]*class="video-player"[^>]*>/.exec(html.slice(html.indexOf('<aside')))?.[0] ?? '';
  for (const part of ['controls=""', 'preload="metadata"', 'aria-label="Clip.mp4"']) assert.ok(player.includes(part), part);
  assert.doesNotMatch(player, /autoplay/i);
});

test('the viewer shows a picture, a video or a sound under its name, with a Close button', () => {
  const view = (asset: object) => renderToStaticMarkup(createElement(MediaViewer, { asset: asset as never, t, onClose: noop }));
  const shown = view(picture);
  assert.match(shown, /<dialog[^>]*class="jini-dialog studio-confirm media-viewer"/);
  assert.match(shown, /<img data-kind="image" src="\/api\/asset-previews\/one" alt="Poster\.psd"\/>/);
  assert.match(shown, />Close</);
  const video = view(clip);
  for (const part of ['<video', 'src="/api/assets/two"', 'controls=""', 'preload="metadata"', 'aria-label="Clip.mp4"']) assert.ok(video.includes(part), part);
  assert.doesNotMatch(video, /autoplay/i);
  assert.match(view(sound), /<audio src="\/api\/assets\/three" controls="" preload="metadata" aria-label="Theme\.mp3"/);
});

test('project menus hold its import, export and history', () => {
  const model = { t, active: undefined, exportFile: async () => undefined };
  assert.deepEqual(show(projectFileMenu(model, noop)), ['Import OTIO', 'Export OTIO (off)']);
  const sent: unknown[] = [];
  const items = historyMenu({ t, busy: false, undo: true, redo: false, onIntent: intent => sent.push(intent) });
  assert.deepEqual(show(items), ['Undo', 'Redo (off)']);
  items[0]!.run();
  assert.deepEqual(sent, [{ kind: 'history', direction: 'undo' }]);
  assert.ok(historyMenu({ t, busy: true, undo: true, redo: true, onIntent: noop }).every(item => item.disabled));
});

const cleanups: (() => unknown)[] = [];
afterEach(async () => { for (const clean of cleanups.splice(0).reverse()) await clean(); });

function browser(address: string) {
  let current = address;
  const url = () => new URL(current, 'http://studio');
  const push = (_: unknown, __: string, next: string) => { current = next; };
  const stubs = {
    location: { get pathname() { return url().pathname; }, get search() { return url().search; }, get hash() { return ''; } },
    history: { state: null, pushState: push, replaceState: push },
    window: Object.assign(new EventTarget(), { HTMLIFrameElement: class {} }),
    document: Object.assign(new EventTarget(), { hidden: true, visibilityState: 'hidden' }),
  };
  for (const [name, value] of Object.entries(stubs)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    cleanups.push(() => before ? Object.defineProperty(globalThis, name, before) : Reflect.deleteProperty(globalThis, name));
  }
  return () => current;
}

async function mounted<Value>(useHook: () => Value) {
  const hook = runHook(useHook);
  const settle = async () => { await hook.settle(); hook.rerender(); };
  await settle();
  cleanups.push(async () => { hook.unmount(); await hook.settle(); });
  return { get current() { return hook.current; }, after: async (act: () => void) => { act(); await settle(); } };
}

test('the Media tab is read from the address and written back to it', async () => {
  const address = browser('/library?tab=videos');
  const session = { api: createApi(async () => new Response('offline', { status: 503 })), stamp: 0,
    invoke: async () => undefined, refresh: noop, setNotice: noop } as unknown as Parameters<typeof useLibrary>[0];
  const hook = await mounted(() => useLibrary(session, () => t));
  assert.equal(hook.current.tab, 'videos');
  await hook.after(() => hook.current.select('one'));
  await hook.after(() => hook.current.setTab('trash'));
  assert.equal(address(), '/library?tab=trash');
  assert.equal(hook.current.trash, true);
  assert.equal(hook.current.selected, undefined);
  await hook.after(() => hook.current.setTab('all'));
  assert.equal(address(), '/library');
});

test('a PATH FFmpeg still leaves Studio\'s own install on offer', () => {
  const page = (source: 'PATH' | 'package') => renderToStaticMarkup(createElement(I18nProvider, { dictionaries, initialLocale: 'en',
    children: createElement(ReadyVideo, { session: {} as never, model: { t, assets: [], install: noop,
      status: { ready: true, missing: [], installerAvailable: true, source } } as never }) }));
  assert.ok(page('PATH').includes('Install FFmpeg'));
  assert.ok(!page('package').includes('Install FFmpeg'));
});

test('the Video tab is read from the address and written back to it', async () => {
  const address = browser('/video?tab=jobs');
  const hook = await mounted(useVideoTab);
  assert.equal(hook.current[0], 'jobs');
  await hook.after(() => hook.current[1]('project'));
  assert.equal(address(), '/video?tab=project');
  await hook.after(() => hook.current[1]('edit'));
  assert.equal(address(), '/video');
});

for (const change of ['selection cleared', 'page hidden']) {
  test('the Library viewer closes and stays closed after ' + change, async context => {
    const store = createSlotStore();
    let active = true;
    let model = libraryModel({ selected: picture.id, select: noop });
    const hook = runHook(() => LibraryPage({ session: {} as never, useLibraryHook: () => model }),
      probe => createElement(PageSlotsProvider, { store, children: createElement(PageActive, { value: active }, probe) }));
    context.after(() => hook.unmount());
    const viewer = () => elements(hook.current).find(element => element.type === MediaViewer);
    elements(hook.current).find(element => element.props.className === 'media-card')!.props.onClick();
    await hook.settle();
    assert.ok(viewer());
    if (change === 'page hidden') active = false;
    else model = libraryModel();
    hook.rerender();
    await hook.settle();
    assert.equal(Boolean(viewer()), false);
    active = true;
    model = libraryModel({ selected: picture.id, select: noop });
    hook.rerender();
    assert.equal(Boolean(viewer()), false);
  });
}
