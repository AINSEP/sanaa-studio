import { type EditorDocument, type EditorDocumentPort, ReleaseBlocked, swapDocument } from '@sanaa/contracts';
import {
  captureDownload, chooseFile, editorLoadMs, type EditorView, filedCopy, frameView, holdInput, ownerChanges, pageCalls,
  pause, pressKey, releaseEditor, until,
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
  next: { key: 'F6', code: 'F6', command: true },
  previous: { key: 'F6', code: 'F6', command: true, shift: true },
} as const;
/** The menu row, with the front document's name, and the tabs under it, in CSS pixels. */
const tabsHeight = 60;
const looks = 10;

function designPage(view: EditorView) {
  const canvas = (ms = 30_000) => until(() => {
    const page = view.document;
    // Shown, with its own words, once the browser takes the graphics device away: nothing answers after that.
    if (page.getElementById('designcraft_graphics_error')?.style.display === 'flex') throw new Error('DesignCraft has stopped. Reload Studio.');
    return page.getElementById('designcraft_loading') ? undefined : page.getElementById('designcraft_canvas') ?? undefined;
  }, 'DesignCraft is still loading. Try again in a moment.', ms);
  const press = async (key: keyof typeof keys) => {
    pressKey(view, await canvas(), keys[key]);
    await pause(settleMs);
  };
  return {
    press,
    tabs: async () => tabStrip(view, await canvas() as HTMLCanvasElement),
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

/**
 * The tab strip as drawn now. The canvas can only be read in the frame that drew it, so ask for a frame and read after
 * it; a canvas read at another time is one flat colour.
 */
async function tabStrip(view: EditorView, canvas: HTMLCanvasElement) {
  const height = Math.round(canvas.height * tabsHeight / canvas.clientHeight);
  for (let attempt = 0; attempt < looks; attempt += 1) {
    // Any input makes DesignCraft draw again; a modifier on its own does nothing else.
    canvas.dispatchEvent(new view.KeyboardEvent('keyup', { key: 'Shift', code: 'ShiftLeft', bubbles: true }));
    const drawn = await new Promise<string | undefined>(resolve => view.requestAnimationFrame(() => view.requestAnimationFrame(() => {
      const copy = view.document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = height;
      const context = copy.getContext('2d', { willReadFrequently: true });
      context?.drawImage(canvas, 0, 0);
      const data = context?.getImageData(0, 0, copy.width, height).data;
      const pixels = data && new Uint32Array(data.buffer);
      resolve(pixels?.some(pixel => pixel !== pixels[0]) ? copy.toDataURL() : undefined);
    })));
    if (drawn) return drawn;
    await pause(100);
  }
  throw new ReleaseBlocked('unchecked');
}

/**
 * DesignCraft keeps several documents, saves only the front one and warns of none when its page goes. So the front one
 * has to be the only one: Next Document must leave the tab strip as it was. Another document is never saved to compare
 * it, as that would mark it saved without the Library having it. That the shortcut works at all (the owner can change
 * it) is shown by opening the filed copy as a second tab, which it must then leave.
 */
async function onlyDocument(page: ReturnType<typeof designPage>, front: EditorDocument) {
  const alone = await page.tabs();
  await page.press('next');
  if (await page.tabs() !== alone) {
    await page.press('previous');
    throw new ReleaseBlocked('other-documents');
  }
  await page.open(front);
  const two = await page.tabs();
  await page.press('next');
  if (await page.tabs() !== two) return;
  await page.close();
  throw new ReleaseBlocked('unchecked');
}

/** The document in front in one embedded DesignCraft. */
export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const calls = pageCalls(frame);
  const changes = ownerChanges(frame);
  const copy = filedCopy();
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
    save: () => run(async page => copy.took(await page.save())),
    filed: copy.filed,
    release: () => releaseEditor(calls, () => frameView(frame), async view => {
      const page = designPage(view);
      const front = await page.save();
      await copy.confirm(front);
      await onlyDocument(page, front);
    }),
    replace: request => run(async (page, view) => {
      const release = holdInput(view);
      try { return await swapDocument(page, request); }
      finally { release(); }
    }),
    watch: changes.watch,
  };
}
