import { chooseFile, type DocumentPage, type EditorDocument, type EditorDocumentEvents } from '@sanaa/contracts';

/*
 * Everything Studio knows about PdfCraft's page. It is opened with `?host=parent`, PdfCraft's documented embedding
 * mode: it reports itself ready, posts the bytes of every Save and says when the document has unsaved edits. It takes no
 * message asking for a save or a close, so those are its own shortcuts. Opening is its own shortcut too: the
 * `pdfcraft:open` message puts every file after the first in a background tab, while File > Open shows it in front.
 */

type Message = { type?: unknown; name?: unknown; bytes?: unknown; dirty?: unknown; error?: unknown };
type View = Window & typeof globalThis;
type State = {
  frame: HTMLIFrameElement; host: View; dirty: boolean; edits: number; ignoreSavesUntil: number;
  events?: EditorDocumentEvents; waiting?: (message: Message) => void; settled?: (ready: boolean) => void;
};
export type PdfPage = DocumentPage & {
  /** How often the owner has started changing a clean document, and whether one is unsaved now. */
  changes(): { edits: number; dirty: boolean };
  watch(events: EditorDocumentEvents): () => void;
  /** Resolves once PdfCraft has reported how its start went, or the wait for that is over: false when it failed. */
  loaded(): Promise<boolean>;
};

/** Studio's own wait for an editor to load: PdfCraft is over 100 MB. */
const readyMs = 120_000;
const replyMs = 10_000;
/** PdfCraft does not confirm a close or an open: this is how long a new frame takes to show either. */
const settleMs = 600;
/** How often to look again for an opened document that is not in front yet. */
const openLooks = 3;
const noOpen = 'PdfCraft did not open the file. Close any open dialog in the editor, answer any password prompt and keep its tab visible.';
const noReply = 'PdfCraft did not save. Open a PDF in it first and keep its tab visible.';

/** Frames that have reported ready, so a later driver for the same frame does not wait for a report already sent. */
const ready = new WeakSet<Window>();

export function pdfPage(frame: HTMLIFrameElement): PdfPage {
  const state: State = { frame, host: frame.ownerDocument.defaultView as View, dirty: false, edits: 0, ignoreSavesUntil: 0 };
  const listener = (event: MessageEvent) => receive(state, event);
  state.host.addEventListener('message', listener);
  const reported = new Promise<boolean>(resolve => { state.settled = resolve; });
  const loaded = async () => {
    const view = state.frame.contentWindow;
    // A page that was ready before this listener existed says nothing more: after the wait, go ahead anyway.
    if (view && ready.has(view)) return true;
    return Promise.race([reported, pause(state, readyMs).then(() => true)]);
  };
  return {
    loaded,
    open: async document => {
      await loaded();
      await open(state, document);
    },
    save: () => save(state),
    close: async () => {
      press(state, { key: 'w', code: 'KeyW' });
      await pause(state, settleMs);
    },
    changes: () => ({ edits: state.edits, dirty: state.dirty }),
    watch: events => {
      state.events = events;
      return () => state.host.removeEventListener('message', listener);
    },
  };
}

/** Only the framed editor itself, on Studio's own origin, is listened to. */
function receive(state: State, event: MessageEvent) {
  const view = state.frame.contentWindow;
  if (view && event.source === view && event.origin === state.host.location.origin) heard(state, view, event);
}

function heard(state: State, view: Window, event: MessageEvent) {
  const message = (event.data ?? {}) as Message;
  started(state, view, message.type);
  if (message.type === 'pdfcraft:dirty') dirtied(state, message.dirty === true);
  if (state.waiting) return state.waiting(message);
  // A save nobody asked for is the owner's own. One that arrives after its call gave up is not.
  if (message.type === 'pdfcraft:save' && Date.now() > state.ignoreSavesUntil) state.events?.saveRequested();
}

/** Either report ends the load; only `ready` means PdfCraft takes files. */
function started(state: State, view: Window, type: unknown) {
  if (type === 'pdfcraft:ready') ready.add(view);
  if (type === 'pdfcraft:ready' || type === 'pdfcraft:failed') state.settled?.(type === 'pdfcraft:ready');
}

function dirtied(state: State, dirty: boolean) {
  state.dirty = dirty;
  if (!dirty) return;
  state.edits += 1;
  state.events?.changed();
}

/** The next message of one of these types, or `undefined` when none arrives in time. */
function reply(state: State, types: readonly string[], ms: number) {
  return new Promise<Message | undefined>(resolve => {
    const done = (message: Message | undefined) => {
      state.host.clearTimeout(timer);
      delete state.waiting;
      resolve(message);
    };
    const timer = state.host.setTimeout(() => done(undefined), ms);
    state.waiting = message => { if (types.includes(String(message.type))) done(message); };
  });
}

const pause = (state: State, ms: number) => new Promise<void>(resolve => { state.host.setTimeout(resolve, ms); });

function editorWindow(state: State) {
  const view = state.frame.contentWindow as View | null;
  if (!view) throw new Error('The editor is not open.');
  return view;
}

async function open(state: State, document: EditorDocument) {
  const view = editorWindow(state);
  const file = new view.File([new Uint8Array(document.bytes)], document.name, { type: 'application/pdf' });
  await chooseFile(view, { ask: () => press(state, { key: 'o', code: 'KeyO' }), file, blocked: noOpen });
  // Looking for the file saves what is in front, so a failed look can leave hand edits marked saved and not filed.
  const unfiled = state.dirty;
  await confirmFront(state, document).catch((error: unknown) => {
    if (unfiled) state.events?.changed();
    throw error;
  });
}

/** Save what is in front, until it is the document just opened: the same name and the same bytes. */
async function confirmFront(state: State, opened: EditorDocument) {
  for (let look = 1; look <= openLooks; look += 1) {
    await pause(state, settleMs);
    const front = await save(state).catch(() => { throw new Error(noOpen); });
    if (sameDocument(front, opened)) return;
  }
  throw new Error(noOpen);
}

/** PdfCraft names what it saves with a `.pdf` ending, and writes an unedited document back byte for byte. */
function sameDocument(front: EditorDocument, opened: EditorDocument) {
  const stem = (name: string) => name.replace(/\.pdf$/i, '');
  return stem(front.name) === stem(opened.name) && front.bytes.length === opened.bytes.length
    && front.bytes.every((byte, at) => byte === opened.bytes[at]);
}

async function save(state: State): Promise<EditorDocument> {
  const answered = reply(state, ['pdfcraft:save', 'pdfcraft:failed'], replyMs);
  press(state, { key: 's', code: 'KeyS' });
  const message = await answered;
  if (!message) {
    state.ignoreSavesUntil = Date.now() + replyMs * 3;
    throw new Error(noReply);
  }
  if (message.type === 'pdfcraft:failed') throw new Error('PdfCraft could not save: ' + String(message.error));
  return { name: String(message.name), bytes: new Uint8Array(message.bytes as ArrayBuffer) };
}

/** The shortcut with the platform's command key, sent to PdfCraft's canvas as if typed there. */
function press(state: State, keys: { key: string; code: string }) {
  const view = editorWindow(state);
  const canvas = view.document.getElementById('pdfcraft');
  if (!canvas) throw new Error('PdfCraft is still loading.');
  canvas.focus();
  const mac = /Mac|iP(hone|ad)/.test(state.host.navigator.platform);
  const init = { ...keys, metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true };
  for (const type of ['keydown', 'keyup']) canvas.dispatchEvent(new view.KeyboardEvent(type, init));
}
