import { type EditorDocument, type EditorDocumentPort, swapDocument } from '@sanaa/contracts';
import {
  captureDownload, chooseFile, editorLoadMs, type EditorView, frameView, holdInput, ownerChanges, pageCalls, pause,
  pressKey, until,
} from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about DesignCraft's page. It has no embedding mode and no page object: Studio types its
 * shortcuts on the canvas, answers its file picker and takes the file its Save would download.
 */

const busy = 'DesignCraft did not answer. Close any open dialog in the editor and keep its tab visible.';
// The page does not say whether a document is open, and a save with none looks the same as one behind a dialog.
const noDocument = 'DesignCraft gave no document. Either nothing is open in the editor (design.create makes a new layout in the '
  + 'Library, and design.document.open opens it) or a dialog is open there: close it and keep the tab visible.';
/** Time for DesignCraft to draw a few frames after a change. */
const settleMs = 600;
const keys = {
  open: { key: 'o', code: 'KeyO', command: true },
  save: { key: 's', code: 'KeyS', command: true },
  close: { key: 'w', code: 'KeyW', command: true },
} as const;

function designPage(view: EditorView) {
  const canvas = (ms = 30_000) => until(() => {
    const page = view.document;
    // Shown, with its own words, once the browser takes the graphics device away: nothing answers after that.
    if (page.getElementById('designcraft_graphics_error')?.style.display === 'flex') throw new Error('DesignCraft has stopped. Reload Studio.');
    return page.getElementById('designcraft_loading') ? undefined : page.getElementById('designcraft_canvas') ?? undefined;
  }, 'DesignCraft is still loading. Try again in a moment.', ms);
  return {
    loaded: (ms: number) => canvas(ms).then(() => true, () => false),
    async open({ name, bytes }: EditorDocument) {
      const target = await canvas();
      const file = new view.File([new Uint8Array(bytes)], name);
      await chooseFile(view, { ask: () => pressKey(view, target, keys.open), file, blocked: busy });
      await pause(settleMs);
    },
    async save() {
      const target = await canvas();
      return captureDownload(view, { ask: () => pressKey(view, target, keys.save), blocked: noDocument });
    },
    /** Close the front document. A swap has just saved it, so DesignCraft closes it without asking. */
    async close() {
      const target = await canvas();
      pressKey(view, target, keys.close);
      await pause(settleMs);
    },
  };
}

/** The document in front in one embedded DesignCraft. */
export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const calls = pageCalls(frame);
  const changes = ownerChanges(frame);
  const run = <T>(work: (page: ReturnType<typeof designPage>, view: EditorView) => Promise<T>) => calls(async () => {
    const view = frameView(frame);
    const result = await work(designPage(view), view);
    changes.listen();
    return result;
  });
  return {
    loaded: async () => {
      const started = !!frame.contentWindow && await designPage(frame.contentWindow as EditorView).loaded(editorLoadMs);
      if (started) changes.listen();
      return started;
    },
    open: next => run(page => page.open(next)),
    save: () => run(page => page.save()),
    replace: request => run(async (page, view) => {
      const release = holdInput(view);
      try { return await swapDocument(page, request); }
      finally { release(); }
    }),
    watch: changes.watch,
  };
}
