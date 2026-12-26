import { type EditorDocument, type EditorDocumentPort } from '@sanaa/contracts';
import { captureDownload, commandDocument, decodeBase64, editorLoadMs, frameView, pageApi, type PageApi, pause, until } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about SoundCraft's page. It publishes `window.soundcraft` for commands, takes a file dropped
 * on its canvas as the owner would drop one (a session opens, sound joins the open session), and sends no messages, so
 * a save is taken from the download it offers.
 */

type Api = PageApi & { docInspect(): Promise<Session>; uiInspect(): Promise<{ dialog: string | null }> };
type Source = { id: number; name: string };
type Session = { name: string; path: string | null; sources: Source[] } & Record<string, unknown>;

const session = /\.scraftz?$/i;
const unnamedSession = 'Untitled';
const busy = 'SoundCraft did not offer the file. Close any open dialog in the editor and keep its tab visible.';
const pollMs = 250;
const polls = 240;

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const api = () => pageApi<Api>(frameView(frame), 'soundcraft');
  const page: Page = { frame, api, execute: async (command, params = {}) => (await api()).execute(command, params) };
  const port = commandDocument(frame, {
    loaded: () => started(frame).then(async () => { await (await api()).docInspect(); return true; }, () => false),
    open: document => session.test(document.name) ? openSession(page, document) : importSound(page, document),
    opens: document => session.test(document.name) ? 'instead' : 'into',
    save: () => save(page),
    execute: ({ command, params }) => page.execute(command, params),
    mark: () => mark(page),
    undo: () => page.execute('edit.undo'),
    look: async () => ({
      text: JSON.stringify(await (await api()).docInspect()),
      picture: async () => decodeBase64(String((await (await api()).screenshot()).data)),
    }),
    silent: true,
  });
  return { ...port, theme: scheme => page.execute('ui.theme', { mode: scheme }) };
}

type Page = {
  frame: HTMLIFrameElement; api(): Promise<Api>; execute: PageApi['execute'];
  /** The sound a session without a name was started from, and the file name it came with. */
  firstSound?: { name: string; source: Source };
};

/** The notice on the page goes away once SoundCraft draws. */
const started = (frame: HTMLIFrameElement) => until(() => {
  const view = frameView(frame) as unknown as { soundcraft?: unknown; document: Document };
  return view.soundcraft && !view.document.getElementById('soundcraft_loading') ? true : undefined;
}, 'SoundCraft is still loading. Try again in a moment.', editorLoadMs);

const inspect = async (page: Page) => (await page.api()).docInspect();

/** Drop a file on the canvas. SoundCraft does not confirm it, and asks first before it discards unsaved work. */
async function drop(page: Page, { name, bytes }: EditorDocument, shown: () => Promise<boolean>) {
  await started(page.frame);
  const view = frameView(page.frame);
  const canvas = view.document.querySelector('canvas')!;
  const files = new view.DataTransfer();
  files.items.add(new view.File([new Uint8Array(bytes)], name));
  for (const type of ['dragover', 'drop']) canvas.dispatchEvent(new view.DragEvent(type, { dataTransfer: files, bubbles: true, cancelable: true }));
  for (let poll = 0; poll < polls; poll += 1) {
    await pause(pollMs);
    if (await shown()) return;
    if ((await (await page.api()).uiInspect()).dialog) throw new Error('SoundCraft is asking a question in its window. Answer it there, then try again.');
  }
  throw new Error('SoundCraft did not open ' + name + '.');
}

/** A session takes the name of the file it came from. */
async function openSession(page: Page, document: EditorDocument) {
  const before = JSON.stringify(await inspect(page));
  await drop(page, document, async () => {
    const now = await inspect(page);
    return now.name === document.name.replace(session, '') && JSON.stringify(now) !== before;
  });
  delete page.firstSound;
}

async function importSound(page: Page, document: EditorDocument) {
  const before = await inspect(page);
  let sources: Source[] = [];
  await drop(page, document, async () => {
    sources = (await inspect(page)).sources;
    return sources.length > before.sources.length;
  });
  if (before.sources.length === 0 && before.name === unnamedSession && !before.path) {
    page.firstSound = { name: document.name.replace(/\.[^.]+$/, ''), source: sources[0]! };
  }
}

/** The rest of a source changes while SoundCraft reads it; a new session counts its sources from one again. */
const sameSource = (one: Source, other: Source) => one.id === other.id && one.name === other.name;

/** Save As is how SoundCraft hands a session over: it downloads it with its sound in one `.scraftz`. */
async function save(page: Page) {
  const { name, path, sources } = await inspect(page);
  const first = page.firstSound;
  const suggested = name === unnamedSession && first && sources.some(source => sameSource(source, first.source)) ? first.name : name;
  const target = (path?.split('/').pop()?.replace(session, '') ?? suggested) + '.scraft';
  return captureDownload(frameView(page.frame), { ask: () => page.execute('session.save_as', { path: target, replace: true }), blocked: busy });
}

/** What moves, or is only how the session is shown, so it does not count as a change. Tracks keep their names. */
const view = new Set(['selection', 'transport', 'zoom', 'tool', 'edit_mode', 'grid', 'nudge', 'dirty', 'path', 'name', 'redo']);

async function mark(page: Page) {
  const history = (await page.execute('engine.history') as { undo: string[] }).undo;
  return JSON.stringify([history, Object.entries(await inspect(page)).filter(([key]) => !view.has(key))]);
}
