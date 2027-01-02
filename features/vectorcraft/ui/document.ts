import { documentDigest, type EditorDocument, type EditorDocumentEvents, type EditorDocumentPort } from '@sanaa/contracts';
import { commandDocument, decodeBase64, frameView, type HostPage, hostPage, pageApi } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about VectorCraft's page. It is opened with `?host=parent`, VectorCraft's embedding mode,
 * which opens a posted file in a new tab and hands over the files its own Save and exports make, and publishes
 * `window.vectorcraft` for commands.
 */

type Api = {
  execute(command: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  uiInspect(): Promise<{ activeDocument: number; documents: { title: string }[] }>;
};
type Info = Readonly<Record<string, unknown>> & { uid: number; path?: string | null };

/** How long VectorCraft has to show a posted file. */
const openChecks = 150;
const openPauseMs = 100;
/** What the AI is told about the document, out of everything VectorCraft says about it. */
const described = ['fileInfoTitle', 'dirty', 'units', 'colorMode', 'tool', 'artboards', 'currentLayer', 'selection', 'history', 'layers'];

export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const host = hostPage(frame, { label: 'VectorCraft', prefix: 'vectorcraft', documents: /\.(vectorcraft|svg|pdf)$/i });
  const vector = calls(frame);
  /** The name Studio posted each tab under. A project keeps the title stored in it, whatever its file is called. */
  const posted = new Map<string, string>();
  /** What the front document's file is called: the name of its last Save, else the one it was opened under. */
  const fileName = async () => {
    const info = await vector.inspect().catch(() => undefined);
    return info && (info.path ?? posted.get(String(info.uid)) ?? await vector.title());
  };

  const port = commandDocument(frame, {
    loaded: host.loaded,
    open: async document => {
      if (!await host.loaded()) throw new Error('VectorCraft did not start.');
      const before = await vector.uid().catch(() => '');
      host.post(document);
      posted.set(await shown(host, vector, before), document.name);
    },
    save: async () => {
      const name = await fileName();
      if (!name) throw new Error('No document is open in VectorCraft.');
      // SVG and PDF stay what they are. A picture opened as artwork is a VectorCraft document.
      const format = /\.(svg|pdf)$/i.exec(name)?.[1]?.toLowerCase() ?? 'vectorcraft';
      // As VectorCraft's own SVG Save does, hidden layers stay in the file.
      const bytes = await vector.file(format, format === 'svg' ? { hiddenLayers: true } : {});
      return { name: name.replace(/\.[^.]+$/, '') + '.' + format, bytes };
    },
    execute: ({ command, params }) => vector.execute(command, params),
    // VectorCraft writes the same document as the same bytes; selecting and zooming do not change them.
    mark: async () => await vector.uid() + ':' + await documentDigest(await vector.file('vectorcraft')),
    document: vector.uid,
    lasting: true,
    count: vector.count,
    undo: () => vector.execute('edit.undo'),
    look: async () => {
      const info = await vector.inspect();
      return { text: JSON.stringify(Object.fromEntries(described.map(key => [key, info[key]]))), picture: () => vector.file('png') };
    },
    watch: events => host.watch({ ...events, exported: exported => { void handedOver(vector, events, exported); } }),
    silent: true,
  });
  return { ...port, theme: scheme => vector.execute('window.brightness', { brightness: scheme === 'light' ? 'light' : 'mediumDark' }) };
}

/** What the driver asks VectorCraft. */
function calls(frame: HTMLIFrameElement) {
  const api = () => pageApi<Api>(frameView(frame), 'vectorcraft');
  const execute = async (command: string, params = {}) => (await api()).execute(command, params);
  /** The name on the front tab, or nothing while VectorCraft has no document. */
  const title = async () => {
    const { documents, activeDocument } = await (await api()).uiInspect();
    return documents[activeDocument]?.title;
  };
  const count = async () => (await (await api()).uiInspect()).documents.length;
  // VectorCraft writes a refused command into its own status bar, so it is not asked about a document it has not got.
  const inspect = async () => {
    if (!await title()) throw new Error('No document is open in VectorCraft.');
    return await execute('document.inspect') as Info;
  };
  const uid = async () => String((await inspect()).uid);
  /**
   * The front document as a file. `document.export` changes nothing; `document.save` fails in the browser once the
   * owner has saved the document, because it then writes to that file's path.
   */
  const file = async (format: string, options = {}) =>
    decodeBase64((await execute('document.export', { format, ...options }) as { dataBase64: string }).dataBase64);
  return { execute, title, count, inspect, uid, file };
}
type Calls = ReturnType<typeof calls>;

/** The tab the posted file opened in. */
async function shown(host: HostPage, vector: Calls, before: string) {
  for (let check = 0; check < openChecks; check += 1) {
    const front = await vector.uid().catch(() => '');
    if (front !== before) return front;
    await host.wait(openPauseMs);
  }
  throw new Error('VectorCraft did not open the file. Close any open dialog in it and try again.');
}

/**
 * VectorCraft hands a first Save under a new extension over the same way as an export. A Save makes the file the
 * document's own; an export and Save a Copy do not.
 */
async function handedOver(vector: Calls, events: EditorDocumentEvents, exported: EditorDocument) {
  if ((await vector.inspect().catch(() => undefined))?.path === exported.name) events.saveRequested();
  else events.exported?.(exported);
}
