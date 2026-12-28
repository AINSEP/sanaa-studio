export { decode, encode } from './page.js';
/*
 * A stand-in for an embedded editor that has no page object and takes no messages: key presses on its canvas, its file
 * picker and the download behind its Save are all there is.
 */
type Listener = (event: unknown) => void;
type Key = { type: string; key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean };
type Picked = { name: string; bytes: Uint8Array };
type KeyedEditor = {
  /** A key went down on the canvas: `C+` is the command key, `A+` Alt and `S+` shift, as in `C+o`. */
  pressed(combo: string): void;
  /** The file picked in the dialog that `pick` showed. */
  opened?(file: Picked): void;
  /** Whether the editor would stop the page from being left. */
  unsaved?(): boolean;
};

/** The browser objects a driver reaches into, with the editor's canvas and elements. */
function editorView({ pressed, unsaved }: KeyedEditor, elements: Map<string, object>) {
  const input = new Map<string, Set<Listener>>();
  const blobs = new Map<string, Blob>();
  /** File names whose download nobody took over. */
  const downloaded: string[] = [];
  class Anchor {
    href = '';
    download = '';
    click() { downloaded.push(this.download); }
  }
  const canvas = {
    focus() {},
    dispatchEvent(event: Key) {
      if (event.type === 'keydown') pressed((event.ctrlKey || event.metaKey ? 'C+' : '') + (event.altKey ? 'A+' : '') + (event.shiftKey ? 'S+' : '') + event.key);
      return true;
    },
  };
  const view = {
    File, Blob, Event,
    KeyboardEvent: class { constructor(readonly type: string, init: object) { Object.assign(this, init); } },
    HTMLAnchorElement: Anchor,
    HTMLInputElement: class { click() {} },
    DataTransfer: class {
      files: File[] = [];
      items = { add: (file: File) => this.files.push(file) };
    },
    URL: { createObjectURL: (blob: Blob) => { const url = 'blob:' + blobs.size; blobs.set(url, blob); return url; } },
    showSaveFilePicker: async () => { throw new Error('Needs a real key press.'); },
    document: {
      getElementById: (id: string) => elements.get(id) ?? (id.endsWith('_canvas') ? canvas : null),
      createElement: () => ({ style: {}, remove() {} }),
      body: { append() {} },
    },
    dispatchEvent: (event: Event) => { if (unsaved?.()) event.preventDefault(); return true; },
    addEventListener: (type: string, listener: Listener) => { input.set(type, (input.get(type) ?? new Set()).add(listener)); },
    removeEventListener: (type: string, listener: Listener) => { input.get(type)?.delete(listener); },
  };
  return { view, input, downloaded };
}

/** The file dialog the editors build: it takes itself down once a file is picked or it is cancelled. */
function fileDialog(elements: Map<string, object>, opened: (file: Picked) => void) {
  const dialog = {
    files: [] as File[],
    dispatchEvent(event: Event) {
      elements.delete('rfd-input');
      const [file] = dialog.files;
      if (event.type === 'change' && file) void file.arrayBuffer().then(bytes => opened({ name: file.name, bytes: new Uint8Array(bytes) }));
      return true;
    },
  };
  return dialog;
}

export function keyedEditor(editor: KeyedEditor) {
  const elements = new Map<string, object>();
  const { view, input, downloaded } = editorView(editor, elements);
  const frame = { contentWindow: view, ownerDocument: { visibilityState: 'visible', activeElement: null } };
  return {
    frame: frame as unknown as HTMLIFrameElement,
    view, elements, downloaded,
    /** Show the file dialog, as the editor's Open does. */
    pick: () => { elements.set('rfd-input', fileDialog(elements, file => editor.opened?.(file))); },
    /** Offer a file for download, as the editor's Save does. */
    download(name: string, bytes: Uint8Array) {
      const anchor = new view.HTMLAnchorElement();
      anchor.href = view.URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      anchor.download = name;
      anchor.click();
    },
    /** The owner's own click or key in the editor. */
    touch: (type: 'pointerup' | 'keyup') => { for (const listener of input.get(type) ?? []) listener({ isTrusted: true }); },
  };
}
