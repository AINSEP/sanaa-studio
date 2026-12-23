import { type EditorDocument, type EditorDocumentPort } from '@sanaa/contracts';
import { commandDocument, decodeBase64, frameView, hostPage, type HostPage, pageApi } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about FilmCraft's page. It is opened with `?host=parent`, FilmCraft's documented embedding
 * mode, which opens posted files and hands over saves and exports, and publishes `window.filmcraft` for commands.
 * A posted project replaces the open one; posted footage or a picture is imported into it.
 */

type Project = { name: string; path: string | null; root: unknown };
type History = { undo: string[] };
type Page = {
  host: HostPage;
  execute(command: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  /** Set while footage is only being made available, which is no change of the owner's. */
  providing: boolean;
};

const project = /\.fcproj$/i;
const openPollMs = 250;
const openPolls = 240;

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const host = hostPage(frame, { label: 'FilmCraft', prefix: 'filmcraft', documents: project });
  const api = () => pageApi(frameView(frame), 'filmcraft');
  const page: Page = { host, providing: false, execute: async (command, params = {}) => (await api()).execute(command, params) };
  const port = commandDocument(frame, {
    loaded: host.loaded,
    open: async document => {
      if (!await host.loaded()) throw new Error('FilmCraft did not start.');
      await (project.test(document.name) ? openProject(page, document) : importFile(page, document));
    },
    opens: document => project.test(document.name) ? 'instead' : 'into',
    provide: file => provide(page, file),
    save: () => save(page),
    execute: ({ command, params }) => page.execute(command, params),
    mark: () => mark(page),
    undo: () => page.execute('edit.undo'),
    look: async () => ({
      text: await describe(page),
      picture: async () => decodeBase64(String((await (await api()).screenshot()).data)),
    }),
    watch: events => host.watch({ ...events, changed: () => { if (!page.providing) events.changed(); } }),
  });
  return { ...port, theme: scheme => page.execute('prefs.set', { key: 'appearance.appearanceMode', value: scheme }) };
}

const inspect = async (page: Page) => await page.execute('project.inspect') as Project;
const history = async (page: Page) => JSON.stringify((await page.execute('history.list') as History).undo);
/** There is no sequence until one is made. */
const sequence = (page: Page) => page.execute('sequence.inspect').catch(() => null);

/** FilmCraft does not confirm a posted file, so wait until it shows. */
async function posted(page: Page, document: EditorDocument, shown: () => Promise<boolean>) {
  page.host.post(document);
  for (let poll = 0; poll < openPolls; poll += 1) {
    await page.host.wait(openPollMs);
    if (await shown()) return;
  }
  throw new Error('FilmCraft did not open ' + document.name + '.');
}

async function openProject(page: Page, document: EditorDocument) {
  await posted(page, document, async () => {
    const { path } = await inspect(page);
    return path?.split('/').pop() === document.name && await history(page) === '[]';
  });
}

async function importFile(page: Page, document: EditorDocument) {
  const before = await history(page);
  await posted(page, document, async () => await history(page) !== before);
}

/**
 * A project finds its footage by file name among what FilmCraft was given before. Importing is the only way to give it
 * one, so the import is undone at once: the file stays available and the open project is as it was.
 */
async function provide(page: Page, file: EditorDocument) {
  // An earlier version of the project is among its sources, and posting it would open it.
  if (project.test(file.name)) return;
  page.providing = true;
  try {
    await importFile(page, file);
    await page.execute('edit.undo');
    // The message about the undone import arrives after its call.
    await page.host.wait(openPollMs);
  } finally {
    page.providing = false;
  }
}

async function save(page: Page) {
  const { name, path } = await inspect(page);
  return page.host.file(() => path ? page.execute('file.save') : page.execute('file.saveAs', { path: name + '.fcproj' }));
}

/** What moves without being an edit, so it does not count against a revert. */
const view = new Set(['playhead', 'selection', 'gapSelection', 'transitionSelection']);

async function mark(page: Page) {
  const { root } = await inspect(page);
  return JSON.stringify([await history(page), root, await sequence(page)], (key, value: unknown) => view.has(key) ? undefined : value);
}

/** The project and the open timeline, without each clip's long list of effect settings. */
async function describe(page: Page) {
  return JSON.stringify({ project: await inspect(page), sequence: await sequence(page) },
    (key, value: unknown) => key === 'effects' || key === 'settings' ? undefined : value);
}
