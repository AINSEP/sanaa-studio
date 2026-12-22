import {
  captureDownload, chooseFile, type EditorDocument, type EditorView,
  guardsLeaving, type KeyPress, pause, pressKey, until,
} from '@sanaa/contracts';

/**
 * Everything Sanaa knows about driving the unmodified PhotoCraft web page lives in this folder: the canvas, its
 * shortcuts, the hidden file input behind File > Open, and the download behind Save.
 */
export type PhotoPage = ReturnType<typeof photoPage>;

const shortcuts = {
  open: { key: 'o', code: 'KeyO', command: true },
  save: { key: 's', code: 'KeyS', command: true },
  close: { key: 'w', code: 'KeyW', command: true },
  /** Answers the "Unsaved changes" dialog with Don't Save. */
  discard: { key: 'd', code: 'KeyD' },
} as const satisfies Record<string, KeyPress>;

const busy = 'PhotoCraft did not answer. Close any open dialog in the editor and keep its tab visible.';
/** Time for PhotoCraft to draw a few frames after a change. */
const settleMs = 400;

export function photoPage(view: EditorView) {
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
      await chooseFile(view, { ask: () => pressKey(view, target, shortcuts.open), file, blocked: busy });
      await pause(settleMs);
    },
    async save(): Promise<EditorDocument> {
      const target = await canvas();
      return captureDownload(view, { ask: () => pressKey(view, target, shortcuts.save), blocked: busy });
    },
    /** Close the active document without keeping it; the caller has already taken a copy. */
    async close() {
      const target = await canvas();
      const unsaved = guardsLeaving(view);
      pressKey(view, target, shortcuts.close);
      await pause(settleMs);
      if (!unsaved) return;
      pressKey(view, target, shortcuts.discard);
      await pause(settleMs);
    },
  };
}
