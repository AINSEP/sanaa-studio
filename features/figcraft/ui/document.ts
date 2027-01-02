import { documentDigest, type EditorDocument, type EditorDocumentPort } from '@sanaa/contracts';
import { commandDocument, decodeBase64, frameView, type HostPage, hostPage, pageApi } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about FigCraft's page. It is opened with `?host=parent&control`: its embedding mode, which
 * opens a posted file in a new tab and hands over the files its own Save and exports make, plus `window.figcraft` for
 * commands.
 */

type Api = {
  execute(command: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  /** The front document, or only `documents: 0` while there is none. */
  docInspect(): Promise<Doc>;
  uiInspect(): Promise<{ notices: { items: readonly { text: string }[] } }>;
  screenshot(): Promise<{ data: string }>;
};
type Doc = Readonly<Record<string, unknown>> & { documents?: number; id: number; name: string };

/** How long FigCraft has to show a posted file. */
const openChecks = 150;
const openPauseMs = 100;
/** What the AI is told about the document. */
const described = ['name', 'kind', 'currentPage', 'dirty', 'selection', 'history', 'variables', 'styles', 'pages'];

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const host = hostPage(frame, { label: 'FigCraft', prefix: 'figcraft', documents: /\.(figcraft|json)$/i });
  const fig = calls(frame);
  /** The file each tab was posted as, and the title FigCraft gave it, which Save As changes. */
  const posted = new Map<number, { file: string; title: string }>();
  /** Each document as opened, saved or first seen. */
  const clean = new Map<number, string>();
  const digest = async () => documentDigest(await fig.bytes());

  const port = commandDocument(frame, {
    loaded: host.loaded,
    open: async document => {
      if (!await host.loaded()) throw new Error('FigCraft did not start.');
      const { id, name } = await opened(host, fig, document);
      posted.set(id, { file: document.name, title: name });
      clean.set(id, await digest());
    },
    save: async () => {
      const { id, name } = await fig.doc();
      const known = posted.get(id);
      const file = (known?.title === name ? known.file : name).replace(/\.(figcraft|fig|penpot|json|svg|png|jpe?g|webp)$/i, '');
      const bytes = await fig.bytes();
      clean.set(id, await documentDigest(bytes));
      return { name: file + '.figcraft', bytes };
    },
    execute: ({ command, params }) => fig.execute(command, params),
    // FigCraft writes the same document as the same bytes; selecting and scrolling do not change them.
    mark: async () => (await fig.doc()).id + ':' + await digest(),
    document: async () => String((await fig.doc()).id),
    lasting: true,
    // When it does not say, there may be others.
    count: async () => (await fig.doc()).documents ?? Infinity,
    // `file` follows the step to whichever page it was made on.
    undo: () => fig.execute('edit.undo', { scope: 'file' }),
    unsaved: async () => {
      const { id } = await fig.doc();
      const now = await digest();
      if (!clean.has(id)) clean.set(id, now);
      return clean.get(id) !== now;
    },
    look: () => look(fig),
    watch: host.watch,
    silent: true,
  });
  return { ...port, theme: scheme => fig.execute(scheme === 'light' ? 'view.themeLight' : 'view.themeDark') };
}

/** What the driver asks FigCraft. */
function calls(frame: HTMLIFrameElement) {
  const api = () => pageApi<Api>(frameView(frame), 'figcraft');
  const execute = async (command: string, params = {}) => (await api()).execute(command, params);
  const doc = async () => {
    const front = await (await api()).docInspect();
    if (front.documents === 0) throw new Error('No document is open in FigCraft.');
    return front;
  };
  /** The front document as a `.figcraft` file, without changing where FigCraft thinks it is saved. */
  const bytes = async () => decodeBase64((await execute('file.saveAs', { data: true }) as { data: string }).data);
  const notices = async () => (await (await api()).uiInspect()).notices.items;
  const screenshot = async () => decodeBase64(String((await (await api()).screenshot()).data));
  return { execute, doc, bytes, notices, screenshot };
}
type Calls = ReturnType<typeof calls>;

/** The document the posted file opened as, or FigCraft's own reason for not opening it. */
async function opened(host: HostPage, fig: Calls, file: EditorDocument) {
  const before = await fig.doc().then(front => front.id, () => undefined);
  const told = (await fig.notices()).length;
  host.post(file);
  for (let check = 0; check < openChecks; check += 1) {
    const front = await fig.doc().catch(() => undefined);
    if (front && front.id !== before) return front;
    const news = (await fig.notices()).slice(told);
    if (news.length) throw new Error('FigCraft could not open the file: ' + news.map(notice => notice.text).join(' '));
    await host.wait(openPauseMs);
  }
  throw new Error('FigCraft did not open the file. Close any open dialog in it and try again.');
}

async function look(fig: Calls) {
  const front = await fig.doc();
  // A page with nothing on it has no picture of its own.
  const picture = () => fig.execute('file.export', { format: 'png' })
    .then(exported => decodeBase64((exported as { data: string }).data), () => fig.screenshot());
  return { text: JSON.stringify(Object.fromEntries(described.map(key => [key, front[key]]))), picture };
}
