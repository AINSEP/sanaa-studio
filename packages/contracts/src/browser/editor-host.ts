import type { EditorDocument, EditorDocumentEvents } from '../editor-document.js';
import { editorLoadMs, type EditorView } from './editor-page.js';

/*
 * The embedding mode the Craft editors share (`?host=parent`, their `craft-web-host` contract): the editor reports
 * itself ready, opens bytes it is posted, posts every file it would otherwise download and says when the document has
 * unsaved edits. Each editor puts its own prefix before the message names.
 */

type Message = { type?: unknown; name?: unknown; bytes?: unknown; dirty?: unknown; saveAs?: unknown; error?: unknown };
type HostOptions = {
  label: string; prefix: string;
  /** The names of files that are the editor's documents, as opposed to its exports. */
  documents: RegExp;
};
type State = HostOptions & {
  frame: HTMLIFrameElement; host: EditorView; dirty: boolean; edits: number; ignoreSavesUntil: number;
  /** The names Studio or the owner gave open documents. */
  names: Set<string>;
  events?: EditorDocumentEvents; waiting?: (message: Message) => void; settled?: (ready: boolean) => void;
};
export type HostPage = ReturnType<typeof hostPage>;

const replyMs = 10_000;

/** Frames that have reported ready, so a later driver for the same frame does not wait for a report already sent. */
const ready = new WeakSet<Window>();

export function hostPage(frame: HTMLIFrameElement, options: HostOptions) {
  const state: State = {
    ...options, frame, host: frame.ownerDocument.defaultView as EditorView, dirty: false, edits: 0, ignoreSavesUntil: 0, names: new Set(),
  };
  const listener = (event: MessageEvent) => receive(state, event);
  state.host.addEventListener('message', listener);
  const reported = new Promise<boolean>(resolve => { state.settled = resolve; });
  return {
    /** Resolves once the editor has reported how its start went, or the wait for that is over: false when it failed. */
    loaded: async () => {
      const view = state.frame.contentWindow;
      // A page that was ready before this listener existed says nothing more: after the wait, go ahead anyway.
      if (view && ready.has(view)) return true;
      return Promise.race([reported, wait(state, editorLoadMs).then(() => true)]);
    },
    /** Post a file to open. The editor does not confirm it. */
    post: ({ name, bytes }: EditorDocument) => {
      const copy = new Uint8Array(bytes).buffer;
      state.names.add(name);
      state.frame.contentWindow!.postMessage({ type: state.prefix + ':open', name, bytes: copy }, state.host.location.origin, [copy]);
    },
    /** The next file the editor hands over after `ask`. */
    file: (ask: () => unknown) => nextFile(state, ask),
    /** How often the owner has started changing a clean document, and whether one is unsaved now. */
    changes: () => ({ edits: state.edits, dirty: state.dirty }),
    wait: (ms: number) => wait(state, ms),
    watch: (events: EditorDocumentEvents) => {
      state.events = events;
      return () => state.host.removeEventListener('message', listener);
    },
  };
}

const wait = (state: State, ms: number) => new Promise<void>(resolve => { state.host.setTimeout(resolve, ms); });

/** Only the framed editor itself, on Studio's own origin, is listened to. */
function receive(state: State, event: MessageEvent) {
  const view = state.frame.contentWindow;
  if (view && event.source === view && event.origin === state.host.location.origin) heard(state, view, event);
}

function heard(state: State, view: Window, event: MessageEvent) {
  const message = (event.data ?? {}) as Message;
  const type = String(message.type).replace(state.prefix + ':', '');
  // Either report ends the load; only `ready` means the editor takes files.
  if (type === 'ready') ready.add(view);
  if (type === 'ready' || type === 'failed') state.settled?.(type === 'ready');
  if (type === 'dirty') dirtied(state, message.dirty === true);
  if (state.waiting) return state.waiting({ ...message, type });
  // A save nobody asked for is the owner's own. One that arrives after its call gave up is not.
  if (type === 'save' && Date.now() > state.ignoreSavesUntil) owners(state, message);
}

function dirtied(state: State, dirty: boolean) {
  state.dirty = dirty;
  if (!dirty) return;
  state.edits += 1;
  state.events?.changed();
}

function owners(state: State, message: Message) {
  if (isExport(state, message)) return state.events?.exported?.(received(message));
  if (message.name) state.names.add(String(message.name));
  state.events?.saveRequested();
}

/**
 * `saveAs: false` is a save of a document under its own name, or a copy under any other name. An editor that sends no
 * `saveAs` says nothing by it, so the name alone decides.
 */
function isExport({ documents, names }: State, { name, saveAs }: Message) {
  if (saveAs === true || typeof name !== 'string') return false;
  return !documents.test(name) || (names.size > 0 && !names.has(name));
}

const received = (message: Message): EditorDocument =>
  ({ name: String(message.name), bytes: new Uint8Array(message.bytes as ArrayBuffer) });

async function nextFile(state: State, ask: () => unknown): Promise<EditorDocument> {
  const answered = reply(state);
  try { await ask(); }
  catch (error) { state.waiting?.({}); throw error; }
  const message = await answered;
  if (!message) {
    state.ignoreSavesUntil = Date.now() + replyMs * 3;
    throw new Error(state.label + ' did not save. Open a document in it first, close any open dialog and keep its tab visible.');
  }
  if (message.type === 'failed') throw new Error(state.label + ' could not save: ' + String(message.error));
  const file = received(message);
  state.names.add(file.name);
  return file;
}

/** The next saved file or failure, or `undefined` when none arrives in time. A message without a type ends the wait. */
function reply(state: State) {
  return new Promise<Message | undefined>(resolve => {
    const done = (message: Message | undefined) => {
      state.host.clearTimeout(timer);
      delete state.waiting;
      resolve(message);
    };
    const timer = state.host.setTimeout(() => done(undefined), replyMs);
    state.waiting = message => {
      if (message.type === undefined) done(undefined);
      else if (message.type === 'save' || message.type === 'failed') done(message);
    };
  });
}
