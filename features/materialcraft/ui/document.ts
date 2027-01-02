import { documentDigest, type EditorDocument, type EditorDocumentPort, ReleaseBlocked, type ReplaceRequest, swapDocument } from '@sanaa/contracts';
import { closeAllKey } from './close-all.js';
import {
  captureDownload, chooseFile, editorLoadMs, type EditorView, frameView, holdInput, ownerChanges, pageCalls, pause,
  pressKey, releaseEditor, until,
} from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about MaterialCraft's page. It has no embedding mode and no page object: Studio types its
 * shortcuts on the canvas, answers its file picker and takes the file its Save would download. Packages open beside
 * each other and Ctrl+S saves the last one worked in. Studio closes none of them. A file with the name of a package that
 * is already open is not read again: MaterialCraft only shows the open one, so every file Studio hands over gets a name
 * of its own.
 */

const busy = 'MaterialCraft did not answer. Close its Home window or any other dialog in the editor and keep its tab visible.';
const unsavable = 'MaterialCraft did not hand over a file: a package made with its own New has none yet. Start one with New material in the Library menu (material.generate, then material.document.open), open a Library material, or click a graph of the package you mean.';
/** Time for MaterialCraft to draw a few frames after a change. */
const settleMs = 800;
/** A shortcut that is taken answers well within this; the Home window takes none. */
const answerMs = 4_000;
const keys = {
  open: { key: 'o', code: 'KeyO', command: true },
  save: { key: 's', code: 'KeyS', command: true },
  back: { key: 'Tab', code: 'Tab', shift: true },
  press: { key: ' ', code: 'Space' },
  cancel: { key: 'Escape', code: 'Escape' },
} as const;

/** Whether MaterialCraft's own settings say its Home window is open. They are written a few seconds after a change. */
function homeRecorded(view: EditorView) {
  return /^home = true$/m.test(view.localStorage.getItem('materialcraft/config.toml') ?? '');
}

type Attempt<T> = (ms: number | undefined) => Promise<T>;

/**
 * Run a shortcut. Only when it was not taken and MaterialCraft records its Home window as open is that window closed, by
 * pressing its close button from the keyboard, and the shortcut tried once more.
 */
async function pastHome<T>(view: EditorView, canvas: HTMLElement, attempt: Attempt<T>) {
  try {
    return await attempt(answerMs);
  } catch (error) {
    if (!homeRecorded(view)) throw error;
    pressKey(view, canvas, keys.back);
    await pause(settleMs);
    pressKey(view, canvas, keys.press);
    await pause(settleMs);
    return attempt(undefined);
  }
}

function materialPage(view: EditorView, names: ReturnType<typeof packageNames>, held: ReturnType<typeof heldPackages>) {
  const canvas = (ms = 30_000) => until(() => view.document.getElementById('materialcraft_loading')
    ? undefined : view.document.getElementById('materialcraft_canvas') ?? undefined,
  'MaterialCraft is still loading. Try again in a moment.', ms);
  return {
    canvas: () => canvas(),
    loaded: (ms: number) => canvas(ms).then(() => true, () => false),
    async open({ name, bytes }: EditorDocument) {
      const target = await canvas();
      const shown = names.next(name);
      const file = new view.File([new Uint8Array(bytes)], shown);
      await pastHome(view, target, ms => chooseFile(view, { ask: () => pressKey(view, target, keys.open), file, blocked: busy, ms }));
      await pause(settleMs);
      return shown;
    },
    async save() {
      const target = await canvas();
      try {
        const saved = await pastHome(view, target, ms => captureDownload(view, { ask: () => pressKey(view, target, keys.save), blocked: unsavable, ms }));
        await held.took(saved.name, saved.bytes);
        return { name: names.of(saved.name), bytes: saved.bytes };
      } catch (error) {
        // A package without a file makes Save ask for one: take that question down again.
        pressKey(view, target, keys.cancel);
        throw error;
      }
    },
    /** Nothing is closed: the next package opens beside the earlier ones and becomes the one Save writes. */
    close: async () => undefined,
  };
}

/**
 * The names packages have in the editor, against the names Studio knows them by: `Wood (2).mcraft` there is the second
 * copy of `Wood.mcraft` here.
 */
function packageNames() {
  const logical = new Map<string, string>();
  return {
    /** A name no package Studio opened has yet. */
    next(name: string) {
      const [, base = name, extension = ''] = /^(.*?)(\.[^.]*)?$/.exec(name) ?? [];
      let shown = name;
      for (let count = 2; logical.has(shown); count += 1) shown = base + ' (' + count + ')' + extension;
      logical.set(shown, name);
      return shown;
    },
    of: (shown: string) => logical.get(shown) ?? shown,
  };
}

/**
 * What Studio knows of each open package: the bytes it last took from the editor, and the bytes the Library has. Taking
 * a package's bytes marks it saved in MaterialCraft, so one the Library does not have would be closed without a word.
 */
function heldPackages() {
  const taken = new Map<string, string>();
  const filed = new Map<string, string>();
  let front = '';
  let first: string | undefined;
  return {
    took: async (shown: string, bytes: Uint8Array) => { front = shown; first ??= shown; taken.set(shown, await documentDigest(bytes)); },
    opened: async (shown: string, bytes: Uint8Array) => { filed.set(shown, await documentDigest(bytes)); },
    filed: () => { const digest = taken.get(front); if (digest) filed.set(front, digest); return undefined; },
    /**
     * Before a swap. Call what it returns once the swap has replaced the document: the package the swap saved first is
     * now part of the one that replaced it, which is the one to file.
     */
    swapping() {
      first = undefined;
      return () => { if (first !== undefined && first !== front) taken.delete(first); };
    },
    confirm() {
      if (!taken.has(front) || taken.get(front) !== filed.get(front)) throw new ReleaseBlocked('unconfirmed');
      if ([...taken].some(([shown, digest]) => digest !== filed.get(shown))) throw new ReleaseBlocked('other-documents');
    },
  };
}

/**
 * Close every package, which MaterialCraft only does without asking when none has unsaved changes. Nothing is then left
 * to save and its picker still opens. A question left on screen is cancelled, and every package stays.
 */
async function closeAll(view: EditorView, canvas: HTMLElement, front: EditorDocument) {
  const chord = closeAllKey(view.localStorage.getItem('materialcraft/config.toml'));
  if (!chord) throw new ReleaseBlocked('unchecked');
  pressKey(view, canvas, chord);
  await pause(settleMs);
  const stillThere = await captureDownload(view, { ask: () => pressKey(view, canvas, keys.save), blocked: unsavable, ms: answerMs })
    .then(() => true, () => false);
  if (stillThere) throw new ReleaseBlocked('unchecked');
  const file = new view.File([new Uint8Array(front.bytes)], 'sanaa-check-' + front.name);
  try {
    await chooseFile(view, { ask: () => pressKey(view, canvas, keys.open), file, blocked: busy, ms: answerMs });
  } catch {
    pressKey(view, canvas, keys.cancel);
    throw new ReleaseBlocked('other-documents');
  }
}

/** A swap has to leave the edited package in front, which MaterialCraft saves as the very bytes it was given. */
async function inFront(page: ReturnType<typeof materialPage>, request: ReplaceRequest) {
  const result = await swapDocument(page, request);
  if (result.replaced && await documentDigest(result.saved.bytes) !== await documentDigest(request.next.bytes)) {
    throw new Error('MaterialCraft did not bring the edited package to the front. Close the packages of the same name in it and try again.');
  }
  return result;
}

/** The active package in one embedded MaterialCraft. */
export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const calls = pageCalls(frame);
  const changes = ownerChanges(frame);
  const names = packageNames();
  const held = heldPackages();
  const run = <T>(work: (page: ReturnType<typeof materialPage>, view: EditorView) => Promise<T>) => calls(async () => {
    const view = frameView(frame);
    const result = await work(materialPage(view, names, held), view);
    changes.listen();
    return result;
  });
  return {
    loaded: async () => {
      const started = !!frame.contentWindow && await materialPage(frame.contentWindow as EditorView, names, held).loaded(editorLoadMs);
      if (started) changes.listen();
      return started;
    },
    open: next => run(async page => { await held.opened(await page.open(next), next.bytes); }),
    save: () => run(page => page.save()),
    replace: request => run(async (page, view) => {
      const release = holdInput(view);
      const replaced = held.swapping();
      try {
        const result = await inFront(page, request);
        if (result.replaced) replaced();
        return result;
      } finally { release(); }
    }),
    filed: held.filed,
    release: () => releaseEditor(calls, () => frameView(frame), async view => {
      const page = materialPage(view, names, held);
      const front = await page.save();
      held.confirm();
      await closeAll(view, await page.canvas(), front);
    }),
    watch: changes.watch,
  };
}
