import {
  craftProjectExtensions, documentDigest, Refusal, type EditorDocument, type Invocation, type LiveEditorDocument, type LiveEditors, type ModuleServices,
} from '@sanaa/contracts';

/** What one AI edit replaced, so it can be taken back while nothing else has changed the document. */
type Undo = { name: string; before: Uint8Array; after: string };
type Config = { editors: LiveEditors; moduleId: string; version: string; signal: AbortSignal; services: ModuleServices };
type Context = { signal?: AbortSignal };
type Work<T> = (editor: LiveEditorDocument, signal: AbortSignal) => Promise<T>;
type Apply<T> = (bytes: Uint8Array) => Promise<T>;
type SaveRequest = {
  id: string; name?: string; operation: string; engine: string;
  /** The Library file's extension, when it is not the one the editor saves with. */
  extension?: string;
  write(path: string, bytes: Uint8Array): Promise<void>;
};
type State = Config & { queue: Promise<unknown>; undos: Undo[]; sources: Source[] };
type Source = { assetId: string; name: string; adds?: boolean };
/** `adds`: the file joins the open document, which then comes from it as well. */
type OpenRequest = { caller?: Invocation['caller']; assetId: string; document: EditorDocument; adds?: boolean };

const attempts = 3;
const maxUndos = 20;
const maxUndoBytes = 256 * 1024 * 1024;

/** Documents are whole files, so only the newest steps back within both limits are kept. The newest one always is. */
export function keptUndos<T extends { before: { byteLength: number } }>(undos: readonly T[]): T[] {
  let from = undos.length;
  let bytes = 0;
  while (from > 0 && undos.length - from < maxUndos) {
    bytes += undos[from - 1]!.before.byteLength;
    if (bytes > maxUndoBytes && from < undos.length) break;
    from -= 1;
  }
  return undos.slice(from);
}

/**
 * One module activation's view of the document open in its editor page, for the tools that work on it. Calls run one at
 * a time, AI edits can be taken back newest first, and a save records the Library file the document was opened from. A
 * caller that leaves stops a call only until it has asked the page to change the document.
 */
export function editorSession(config: Config) {
  const state: State = { ...config, queue: Promise.resolve(), sources: [], undos: [] };
  return {
    run: <T>(context: Context, work: Work<T>) => run(state, context, work),
    async open(editor: LiveEditorDocument, { caller, assetId, document, adds = false }: OpenRequest) {
      await editor.open(document);
      const source = { assetId, name: document.name };
      state.sources = adds ? [...state.sources.filter(known => known.assetId !== assetId), { ...source, adds }] : [source];
      state.undos = [];
      if (caller === 'agent') config.editors.show?.(config.moduleId);
    },
    /** The open document also comes from this Library file. */
    adds: (source: { assetId: string; name: string }) => { state.sources = [...state.sources, { ...source, adds: true }]; },
    edit: <T extends { bytes: Uint8Array }>(editor: LiveEditorDocument, apply: Apply<T>, stepCount?: number) => edit(state, editor, { apply, stepCount }),
    revert: (editor: LiveEditorDocument) => revert(state, editor),
    save: (editor: LiveEditorDocument, request: SaveRequest) => saveToLibrary(state, editor, request),
  };
}
export type EditorSession = ReturnType<typeof editorSession>;

function run<T>(state: State, context: Context, work: Work<T>): Promise<T> {
  const { editors, moduleId, version } = state;
  const signal = AbortSignal.any([state.signal, ...context.signal ? [context.signal] : []]);
  const result = state.queue.then(async () => {
    signal.throwIfAborted();
    const target = { moduleId, version };
    const reading = await editors.connect({ ...target, signal });
    const changing = await editors.connect({ ...target, signal: state.signal });
    return work(finishing(reading, changing, signal), signal);
  });
  state.queue = result.catch(() => undefined);
  return result;
}

/**
 * Reading the page stops with the caller. A change is not sent once the caller has left, but one that was sent, and the
 * page being told of a save, stop only with the module: what follows them records the result.
 */
function finishing(reading: LiveEditorDocument, changing: LiveEditorDocument, caller: AbortSignal): LiveEditorDocument {
  const send = <T>(change: () => Promise<T>) => { caller.throwIfAborted(); return change(); };
  const { commands } = changing;
  return {
    ...reading,
    open: async document => send(() => changing.open(document)),
    replace: async swap => send(() => changing.replace(swap)),
    saved: name => changing.saved(name),
    ...commands && reading.commands && { commands: {
      look: reading.commands.look,
      run: async steps => send(() => commands.run(steps)),
      revert: async () => send(() => commands.revert()),
    } },
  };
}

/**
 * Save the open document, change the copy with `apply`, and swap it in only while the editor still holds what was
 * saved. A newer document (the owner kept working) gets the edit redone on top of it.
 */
async function edit<T extends { bytes: Uint8Array }>(state: State, editor: LiveEditorDocument, change: { apply: Apply<T>; stepCount?: number }): Promise<T> {
  const { apply, stepCount } = change;
  let current = await editor.save();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = await apply(current.bytes);
    const expected = await documentDigest(current.bytes);
    const swap = await editor.replace({ stepCount, expected, next: { name: current.name, bytes: result.bytes } });
    if (swap.replaced) {
      // Older steps stay reachable only if nothing else changed the document since the newest one.
      const last = state.undos.at(-1);
      const older = last?.name === current.name && last.after === expected ? state.undos : [];
      state.undos = keptUndos([...older, { name: current.name, before: current.bytes, after: await documentDigest(swap.saved.bytes) }]);
      return result;
    }
    current = sameDocument(current, swap.current);
  }
  throw new Refusal('unavailable', 'The document kept changing while the edit ran, so nothing was replaced. Try again when the owner pauses.');
}

/** An edit is never carried over to another document the owner switched to. */
function sameDocument(before: EditorDocument, now: EditorDocument) {
  if (now.name === before.name) return now;
  throw new Refusal('unavailable', 'A different document became active (' + now.name + '), so nothing was replaced.');
}

async function revert(state: State, editor: LiveEditorDocument) {
  const undo = state.undos.at(-1);
  if (!undo) throw new Refusal('unavailable', 'There is no AI edit to take back.');
  const swap = await editor.replace({ expected: undo.after, next: { name: undo.name, bytes: undo.before } });
  if (!swap.replaced) throw new Refusal('unavailable', 'The document changed after the last AI edit, so it was left as it is.');
  state.undos.pop();
  // A saved copy need not match the bytes it was loaded from, so the next step back starts from what the page holds now.
  const older = state.undos.at(-1);
  if (older) older.after = await documentDigest(swap.saved.bytes);
}

async function saveToLibrary(state: State, editor: LiveEditorDocument, request: SaveRequest) {
  const { id, name, operation, engine, write } = request;
  const document = await editor.save();
  const extension = request.extension ?? extensionOf(document.name);
  const staging = await state.services.staging();
  try {
    const path = staging.directory + '/document.' + extension;
    await write(path, document.bytes);
    const provenance = { sourceIds: sourceIds(state.sources, document.name), operation, params: { engine, version: state.version } };
    // A name the caller gave is kept. The document's own name takes a number once the Library already uses it.
    const output = { id, name: stem(name ?? document.name) + '.' + extension, path, provenance, ...name === undefined && { distinct: true } };
    const filed = await state.services.library.publishMany({ outputs: [output] });
    // The item is already filed: a page that cannot be told only keeps warning before it is left.
    await editor.saved(document.name).catch(() => undefined);
    return { ...filed };
  } finally {
    await staging.dispose();
  }
}

/** An opened asset is a source while the active document still carries its name; one that was added stays one. */
function sourceIds(sources: readonly Source[], active: string) {
  return sources.filter(source => source.adds || stem(source.name) === stem(active)).map(source => source.assetId);
}

const extensionOf = (name: string) => /\.([A-Za-z0-9]{1,20})$/.exec(name)?.[1]?.toLowerCase() ?? 'bin';

const projectExtension = new RegExp('(?:' + craftProjectExtensions.map(extension => '\\' + extension).join('|') + ')$', 'i');
/** A file name without its last extension. */
export const stem = (name: string) => name.replace(projectExtension.test(name) ? projectExtension : /\.[A-Za-z0-9]{1,5}$/, '');
