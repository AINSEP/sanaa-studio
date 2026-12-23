import { type EditorDocument, type EditorDocumentPort } from '@sanaa/contracts';
import { captureDownload, commandDocument, decodeBase64, editorLoadMs, type EditorView, frameView, pageApi, pause, until } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about EffectCraft's page. It publishes `window.effectcraft`: commands, and `addFile`, which
 * opens a project or imports footage and keeps the bytes in the page's own files. It sends no messages, so a save is
 * taken from the download it offers, and the owner's changes are found by looking at the history.
 */

type Api = {
  execute(command: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  addFile(file: File): Promise<unknown>;
  renderFrame(params: object): Promise<{ png: string }>;
  screenshot(): Promise<Record<string, unknown>>;
};
type Loading = { readyMs?: number; error?: string };
type Summary = { path: string | null; items: unknown[]; selectedLayers?: unknown; time?: unknown; renderer?: unknown };
type History = { current: number; states: { id: string }[] };

const project = /\.ecproj$/i;
const busy = 'EffectCraft did not offer the file. Close any open dialog in the editor and keep its tab visible.';
const pollMs = 250;
const polls = 240;

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const loaded = () => until(() => startOf(frame), 'EffectCraft is still loading. Try again in a moment.', editorLoadMs);
  const api = async () => {
    if (!await loaded()) throw new Error('EffectCraft did not start.');
    return pageApi<Api>(frameView(frame), 'effectcraft');
  };
  const execute = async (command: string, params = {}) => (await api()).execute(command, params);
  const page: Page = { api, execute, view: () => frameView(frame) };
  const port = commandDocument(frame, {
    loaded,
    open: document => project.test(document.name) ? openProject(page, document) : importFile(page, document),
    opens: document => project.test(document.name) ? 'instead' : 'into',
    provide: file => provide(page, file),
    save: () => save(page),
    execute: ({ command, params }) => execute(command, params),
    mark: () => mark(page),
    undo: () => execute('edit.undo'),
    look: () => look(page),
    silent: true,
  });
  return { ...port, theme: scheme => execute('prefs.set', { key: 'appearance.appearanceMode', value: scheme }) };
}

type Page = { api(): Promise<Api>; execute(command: string, params?: object): Promise<unknown>; view(): EditorView };

/** Its page object is there before EffectCraft has started, so what counts is what the page says about the start. */
function startOf(frame: HTMLIFrameElement) {
  const load = (frame.contentWindow as unknown as { effectcraftLoad?: Loading } | null)?.effectcraftLoad;
  if (load?.error) return false;
  return load?.readyMs ? true : undefined;
}

const summary = async (page: Page) => await page.execute('project.summary') as Summary;

async function stateId(page: Page) {
  const { current, states } = await page.execute('edit.history.list') as History;
  return states[current]?.id ?? '';
}

/** `addFile` answers before the file has been read, so wait until it shows. */
async function add(page: Page, { name, bytes }: EditorDocument, shown: () => Promise<boolean>) {
  const { File } = page.view();
  await (await page.api()).addFile(new File([new Uint8Array(bytes)], name));
  for (let poll = 0; poll < polls; poll += 1) {
    if (await shown()) return;
    await pause(pollMs);
  }
  throw new Error('EffectCraft did not open ' + name + '.');
}

/** The name alone would take an open project of the same name for this one: loading a project also starts a new state. */
async function openProject(page: Page, document: EditorDocument) {
  const before = await stateId(page);
  await add(page, document, async () => await stateId(page) !== before && nameOf((await summary(page)).path) === document.name);
}

async function importFile(page: Page, document: EditorDocument) {
  const before = await stateId(page);
  await add(page, document, async () => await stateId(page) !== before);
}

/** Footage for a project opened next: imported, which keeps the file in the page, and taken out of the open project. */
async function provide(page: Page, file: EditorDocument) {
  // An earlier version of the project is among its sources, and adding it would open it.
  if (project.test(file.name)) return;
  await importFile(page, file);
  await page.execute('edit.undo');
}

const nameOf = (path: string | null) => path?.split('/').pop();

async function save(page: Page) {
  const path = nameOf((await summary(page)).path) ?? 'Untitled.ecproj';
  return captureDownload(page.view(), { ask: () => page.execute('file.saveAs', { path }), blocked: busy });
}

/** There is no composition until one is made. */
const composition = (page: Page) => page.execute('comp.info').catch(() => null);

async function mark(page: Page) {
  const { items } = await summary(page);
  return JSON.stringify([await stateId(page), items, await composition(page)]);
}

async function look(page: Page) {
  const { renderer: _renderer, ...state } = await summary(page);
  return { text: JSON.stringify({ project: state, composition: await composition(page) }), picture: () => picture(page) };
}

/** The frame at the current time, or the editor's window while there is no composition to render. */
async function picture(page: Page) {
  const api = await page.api();
  return decodeBase64(await api.renderFrame({}).then(({ png }) => png, async () => String((await api.screenshot()).png)));
}
