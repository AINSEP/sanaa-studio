import { chooseFile, pause, until, type EditorDocument } from '@sanaa/contracts';
import { createKeys, shortcuts } from './keys.js';

/**
 * Everything Sanaa knows about driving the unmodified PhotoCraft web page lives in this folder: the canvas, its
 * shortcuts, the hidden file input behind File > Open, and the download behind Save.
 */
export type PhotoPage = ReturnType<typeof photoPage>;
type View = Window & typeof globalThis;

const busy = 'PhotoCraft did not answer. Close any open dialog in the editor and keep its tab visible.';
/** Time for PhotoCraft to draw a few frames after a change. */
const settleMs = 400;

export function photoPage(view: View) {
  const keys = createKeys(view);
  const canvas = (ms = 30_000) => until(() => {
    const page = view.document;
    if (page.getElementById('photocraft_stopped')?.hidden === false) throw new Error('PhotoCraft has stopped. Reload Studio.');
    return page.getElementById('photocraft_loading') ? undefined : page.getElementById('photocraft_canvas') ?? undefined;
  }, 'PhotoCraft is still loading. Try again in a moment.', ms);
  return {
    /** True once the canvas is there to take a file, false when PhotoCraft stops or does not get there in `ms`. */
    loaded: (ms: number) => canvas(ms).then(() => true, () => false),
    async open({ name, bytes }: EditorDocument) {
      const target = await canvas();
      const file = new view.File([new Uint8Array(bytes)], name);
      await chooseFile(view, { ask: () => keys.press(target, shortcuts.open), file, blocked: busy });
      await pause(settleMs);
    },
    async save(): Promise<EditorDocument> {
      const target = await canvas();
      return captureDownload(view, () => keys.press(target, shortcuts.save));
    },
    /** Close the active document without keeping it; the caller has already taken a copy. */
    async close() {
      const target = await canvas();
      const unsaved = hasUnsavedWork(view);
      keys.press(target, shortcuts.close);
      await pause(settleMs);
      if (!unsaved) return;
      keys.press(target, shortcuts.discard);
      await pause(settleMs);
    },
  };
}

/** PhotoCraft guards leaving the page while any document has unsaved work. */
function hasUnsavedWork(view: View) {
  const leaving = new view.Event('beforeunload', { cancelable: true });
  view.dispatchEvent(leaving);
  return leaving.defaultPrevented || (leaving as BeforeUnloadEvent).returnValue === false;
}

/** Take the bytes of the file PhotoCraft offers for download, without downloading it. */
async function captureDownload(view: View, ask: () => void): Promise<EditorDocument> {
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
  try {
    ask();
    const { name, blob } = await until(() => download, busy);
    return { name, bytes: new Uint8Array(await blob.arrayBuffer()) };
  } finally {
    urls.createObjectURL = createUrl;
    anchor.click = click;
  }
}
