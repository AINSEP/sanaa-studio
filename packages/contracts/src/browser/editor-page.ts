import {
  documentDigest, ReleaseBlocked,
  type EditorDocument, type EditorDocumentEvents, type EditorDocumentPort, type EditorLook, type EditorStep,
} from '../editor-document.js';
import { until } from './rfd-chooser.js';

/*
 * What the page drivers of the embedded Craft editors share. A driver runs in Studio's page and works the unmodified
 * editor in its frame. Names, keys and commands of one editor belong in that module's own driver.
 */

export type EditorView = Window & typeof globalThis;
/** Studio's own wait for an editor to load: some are over 200 MB. */
export const editorLoadMs = 120_000;

export function frameView(frame: HTMLIFrameElement) {
  const view = frame.contentWindow as EditorView | null;
  if (!view) throw new Error('The editor is not open.');
  return view;
}

/**
 * Calls to one editor run one at a time, only while the owner can see the tab (the editors draw, and so answer, only
 * then), and give the keyboard focus back afterwards.
 */
export function pageCalls(frame: HTMLIFrameElement) {
  const studio = frame.ownerDocument;
  let queue: Promise<unknown> = Promise.resolve();
  let retired = false;
  function run<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(async () => {
      if (retired) throw new Error('The editor is reloading. Try again in a moment.');
      if (studio.visibilityState !== 'visible') throw new Error('The Studio tab is hidden. Keep it visible and try again.');
      const focused = studio.activeElement as HTMLElement | null;
      try { return await work(); }
      finally { if (focused !== frame) focused?.focus(); }
    });
    queue = result.catch(() => undefined);
    return result;
  }
  /** The page is about to be thrown away, so nothing may be done to it after this. */
  return Object.assign(run, { retire: () => { retired = true; } });
}

export type KeyPress = { key: string; code: string; command?: boolean; shift?: boolean; alt?: boolean };

/** One key press on the editor's canvas as if typed there; `command` adds the platform's command key. */
export function pressKey(view: EditorView, canvas: HTMLElement, { key, code, command = false, shift = false, alt = false }: KeyPress) {
  canvas.focus();
  const apple = /Mac|iP(hone|ad)/.test(navigator.platform);
  const init = { key, code, shiftKey: shift, altKey: alt, metaKey: command && apple, ctrlKey: command && !apple, bubbles: true, cancelable: true };
  for (const type of ['keydown', 'keyup']) canvas.dispatchEvent(new view.KeyboardEvent(type, init));
}

/**
 * Whether the open document still is what the Library last got from this editor. A driver notes each save it takes,
 * and Studio says when that save was filed.
 */
export function filedCopy() {
  let taken: Uint8Array | undefined;
  let filed: Uint8Array | undefined;
  return {
    took: (document: EditorDocument) => { taken = document.bytes; return document; },
    filed: () => { filed = taken; return undefined; },
    async confirm({ bytes }: EditorDocument) {
      if (!filed || await documentDigest(bytes) !== await documentDigest(filed)) throw new ReleaseBlocked('unconfirmed');
    },
  };
}

/**
 * Run an editor's check that its page can be thrown away. The owner's input stays off it from the check until the page
 * goes, so nothing is added that the check did not see.
 */
export async function releaseEditor(calls: ReturnType<typeof pageCalls>, view: () => EditorView, check: (view: EditorView) => Promise<void>) {
  await calls(async () => {
    const page = view();
    const letGo = holdInput(page);
    try { await check(page); }
    catch (error) { letGo(); throw error; }
    calls.retire();
  });
}

/** Whether the editor would stop the page from being left because of unsaved work. */
export function guardsLeaving(view: EditorView) {
  const leaving = new view.Event('beforeunload', { cancelable: true });
  view.dispatchEvent(leaving);
  return leaving.defaultPrevented || (leaving as BeforeUnloadEvent).returnValue === false;
}

/** Take the bytes of the file the editor offers for download after `ask`, without downloading it. */
export async function captureDownload(view: EditorView, { ask, blocked, ms }: { ask(): unknown; blocked: string; ms?: number }): Promise<EditorDocument> {
  const urls = view.URL;
  const createUrl = urls.createObjectURL;
  const anchor = view.HTMLAnchorElement.prototype;
  const click = anchor.click;
  const blobs = new Map<string, Blob>();
  let download: { name: string; blob: Blob } | undefined;
  urls.createObjectURL = value => {
    const url = createUrl.call(urls, value);
    if (value instanceof view.Blob) blobs.set(url, value);
    return url;
  };
  anchor.click = function (this: HTMLAnchorElement) {
    const blob = blobs.get(this.href);
    if (blob && this.download) download = { name: this.download, blob };
    else click.call(this);
  };
  // An editor that writes through the system's save dialog needs a real key press for it; without one it downloads.
  const showPicker = hide(view, 'showSaveFilePicker');
  try {
    await ask();
    const { name, blob } = await until(() => download, blocked, ms);
    return { name, bytes: new Uint8Array(await blob.arrayBuffer()) };
  } finally {
    urls.createObjectURL = createUrl;
    anchor.click = click;
    showPicker();
  }
}

/** Make `name` read as absent on `target`, and return how to put it back as it was. */
function hide(target: object, name: string) {
  const own = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { value: undefined, configurable: true, writable: true });
  return () => {
    if (own) Object.defineProperty(target, name, own);
    else delete (target as Record<string, unknown>)[name];
  };
}

/**
 * Keep the owner's pointer and keyboard off the editor while a document is being swapped, so nothing lands on it half
 * way. Studio's own key presses are not trusted events and pass. Returns how to let go.
 */
export function holdInput(view: EditorView) {
  const cover = view.document.createElement('div');
  cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:progress';
  view.document.body.append(cover);
  const swallow = (event: Event) => {
    if (!event.isTrusted) return;
    event.stopImmediatePropagation();
    event.preventDefault();
  };
  const types = ['keydown', 'keyup', 'keypress', 'paste'] as const;
  for (const type of types) view.addEventListener(type, swallow, true);
  return () => {
    cover.remove();
    for (const type of types) view.removeEventListener(type, swallow, true);
  };
}

/**
 * For an editor that reports no unsaved work: once it has loaded, the owner's own input in it counts as a change. A warning too many is better than lost work, and nothing is saved behind the owner's back.
 */
export function ownerChanges(frame: HTMLIFrameElement) {
  let events: EditorDocumentEvents | undefined;
  let view: EditorView | undefined;
  const heard = (event: Event) => { if (event.isTrusted) events?.changed(); };
  const types = ['pointerup', 'keyup'] as const;
  const stop = () => {
    for (const type of types) view?.removeEventListener(type, heard, true);
    view = undefined;
  };
  return {
    /** The frame holds the editor now, so listen to it. */
    listen: () => {
      if (view === frame.contentWindow) return;
      stop();
      view = frameView(frame);
      for (const type of types) view.addEventListener(type, heard, true);
    },
    watch: (next: EditorDocumentEvents) => {
      events = next;
      return () => { events = undefined; stop(); };
    },
  };
}

/** The page object several editors publish on their window (`craft-web-api`). */
export type PageApi = {
  execute(command: string, params?: Readonly<Record<string, unknown>>): Promise<unknown>;
  screenshot(params?: object): Promise<Record<string, unknown>>;
};

/** The editor's page object, once it is there. */
export const pageApi = <T extends object = PageApi>(view: EditorView, name: string, ms = editorLoadMs) =>
  until(() => (view as unknown as Record<string, T | undefined>)[name], 'The editor is still loading. Try again in a moment.', ms);

export function encodeBase64(bytes: Uint8Array) {
  let binary = '';
  // One call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}

export function decodeBase64(text: string) {
  const binary = atob(text);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

/** What the editor says about the document, and how to take its picture, which can fail on its own. */
export type PageLook = { text: string; picture(): Promise<Uint8Array> };

/** One open editor whose page takes commands on the open document. */
export type CommandPage = {
  /** Resolves false when the editor failed to start. */
  loaded(): Promise<boolean>;
  open(document: EditorDocument): Promise<unknown>;
  provide?(file: EditorDocument): Promise<unknown>;
  save(): Promise<EditorDocument>;
  execute(step: EditorStep): Promise<unknown>;
  /** Where the document's history stands. It differs after every change, and is the same again once that is undone. */
  mark(): Promise<string>;
  /** Which document is in front, for an editor that holds several: its Undo only reaches that one. */
  document?(): Promise<string>;
  /** `document` names a document the same way for as long as it is open, so its unsaved changes can be kept apart. */
  lasting?: boolean;
  /** How many documents are open, for an editor that holds several. */
  count?(): Promise<number>;
  /** Take back one step. `target` is the mark being returned to, for an editor that puts it back instead of undoing. */
  undo(target: string): Promise<unknown>;
  look(): Promise<PageLook>;
  watch?(events: EditorDocumentEvents): () => void;
  /**
   * Where a file goes: `beside` the open document unless said otherwise, `instead` of the one document the editor holds,
   * or `into` the open document, which has then changed.
   */
  opens?(document: EditorDocument): 'beside' | 'instead' | 'into';
  /** The editor does not say when the owner changes something: look at `mark` after the owner's own input. */
  silent?: boolean;
  /** For a `silent` editor whose mark also moves without unsaved work, as when the owner browses to another item. */
  unsaved?(): Promise<boolean>;
};
/** `ran`: how many commands the edit ran. `moved`: it left another document in front than it started on. */
type Last = { before: string; after: string; ran: number; moved: boolean };
/** `filed`: where the document stood when the Library last got it or it was opened. `taken`: where the last save read it. */
type State = { page: CommandPage; frame: HTMLIFrameElement; last?: Last; filed?: string; taken?: { at: string; document?: string }; events?: EditorDocumentEvents };

/** How many undo steps one command may take to take back. */
const undosPerStep = 4;
const inputPauseMs = 1_000;

/** The document open in an editor whose page takes commands. */
export function commandDocument(frame: HTMLIFrameElement, page: CommandPage): EditorDocumentPort {
  const run = pageCalls(frame);
  const state: State = { frame, page };
  return {
    loaded: () => page.loaded(),
    open: next => run(() => open(state, next)),
    ...page.provide ? { provide: file => run(async () => { await page.provide!(file); }) } : {},
    save: () => run(async () => {
      const saved = await page.save();
      state.taken = { at: await position(page), document: await nameFront(page) };
      return saved;
    }),
    filed: () => { if (state.taken) state.filed = state.taken.at; return state.taken?.document; },
    ...page.count ? { others: async () => await page.count!() > 1 } : {},
    replace: async () => { throw new Error('This editor changes its open document directly.'); },
    commands: {
      run: steps => run(() => runSteps(state, steps)),
      revert: () => run(() => revert(state)),
      look: () => run(() => look(page)),
    },
    watch: events => watch(state, run, events),
  };
}

/** A picture that cannot be taken costs only the picture: the answer keeps the text and says why. */
async function look(page: CommandPage): Promise<EditorLook> {
  const { text, picture } = await page.look();
  try { return { text, picture: await picture() }; }
  catch (error) { return { text, missing: reasonOf(error) }; }
}

async function open(state: State, next: EditorDocument) {
  const { page } = state;
  const place = page.opens?.(next) ?? 'beside';
  if (place === 'instead' && state.filed !== undefined && await position(page) !== state.filed) {
    throw new Error('The open document has changes that are not saved, and opening ' + next.name + ' would replace it. Save it first.');
  }
  await page.open(next);
  delete state.last;
  if (place === 'into') return noteChange(state);
  // A save of the document that was open before says nothing about this one.
  delete state.taken;
  state.filed = await position(page);
}

/** An editor without a document has no history to read. */
const position = (page: CommandPage) => page.mark().catch(() => '');
const front = async (page: CommandPage) => await page.document?.().catch(() => '') ?? '';
/** The front document by the name its unsaved changes are kept under. */
const nameFront = async (page: CommandPage) => page.lasting ? page.document?.().catch(() => undefined) : undefined;
/** Told at once when there is no name to ask for. */
async function noteChange({ page, events }: State) {
  if (page.lasting) events?.changed(await nameFront(page));
  else events?.changed();
}

async function runSteps(state: State, steps: readonly EditorStep[]) {
  const { page } = state;
  const before = await position(page);
  const held = await front(page);
  // Steps before one that fails have run, so the document counts as changed either way.
  await noteChange(state);
  const results: string[] = [];
  // Counted before it runs: a command that fails part-way may still have changed something.
  let ran = 0;
  try {
    for (const step of steps) {
      ran += 1;
      results.push(asText(await page.execute(step)));
    }
  } catch (error) {
    const done = results.length ? 'The ' + results.length + ' before it ran and can be reverted.' : 'Nothing was changed.';
    throw new Error('Step ' + (results.length + 1) + ' (' + steps[results.length]!.command + ') failed: ' + reasonOf(error) + '. ' + done);
  } finally {
    const after = await position(page);
    const moved = await front(page) !== held;
    if (after !== before) state.last = { before, after, ran, moved };
    if (moved) await noteChange(state);
  }
  return results;
}

/** The error comes from the frame, so it is no `Error` of this page. */
const reasonOf = (error: unknown) => String((error as { message?: unknown } | undefined)?.message ?? error).replace(/\.$/, '');

/** Editors answer nothing, plain values or JSON text. */
const asText = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value ?? null);

async function revert(state: State) {
  const { page, last } = state;
  if (!last) throw new Error('There is no AI edit to take back.');
  if (await position(page) !== last.after) throw new Error('The document changed after the last AI edit, so it was left as it is.');
  // Undo would take back another document's history there, so it is not tried.
  if (last.moved) throw new Error('The last AI edit opened or switched to another document. Use Undo in the editor.');
  delete state.last;
  for (let count = 0; count < undosPerStep * last.ran; count += 1) {
    await page.undo(last.before);
    if (await position(page) === last.before) return;
  }
  throw new Error('The last AI edit could not be taken back exactly. Check the document with Undo and Redo in the editor.');
}

type Run = ReturnType<typeof pageCalls>;

function watch(state: State, run: Run, events: EditorDocumentEvents) {
  const { page } = state;
  state.events = events;
  // What the editor starts with is nobody's change.
  if (page.silent || page.opens) {
    void page.loaded().then(started => started ? run(async () => { state.filed ??= await position(page); }) : undefined).catch(() => undefined);
  }
  const stops = [page.watch?.({ ...events, changed: () => { void noteChange(state); } })];
  if (page.silent) stops.push(watchInput(state, run));
  return () => { for (const stop of stops) stop?.(); };
}

async function changedByHand(state: State) {
  if (state.page.unsaved) return state.page.unsaved();
  const now = await position(state.page);
  state.filed ??= '';
  return now !== state.filed;
}

/** After the owner's own input settles, compare the document with what was last opened or saved. */
function watchInput(state: State, run: Run) {
  const view = frameView(state.frame);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const compare = async () => { if (await changedByHand(state)) await noteChange(state); };
  const onInput = (event: Event) => {
    if (!event.isTrusted) return;
    clearTimeout(timer);
    timer = setTimeout(() => { void run(compare).catch(() => undefined); }, inputPauseMs);
  };
  const types = ['pointerup', 'keyup'] as const;
  for (const type of types) view.addEventListener(type, onInput, true);
  return () => {
    clearTimeout(timer);
    for (const type of types) view.removeEventListener(type, onInput, true);
  };
}
