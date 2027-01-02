import { type ColorScheme, type DocumentPage, type EditorDocument, type EditorInput, unanswered } from '@sanaa/contracts';
import { besideInTabs, captureDownload, chooseFile, editorScreen, type EditorTabs, type EditorView, guardsLeaving, type KeyPress, pause, pressKey, tabStrip, until } from '@sanaa/contracts/browser';

/**
 * Everything Sanaa knows about driving the unmodified PhotoCraft web page lives in this folder: the canvas, its
 * shortcuts, the hidden file input behind File > Open, and the download behind Save.
 */
export type PhotoPage = ReturnType<typeof photoPage>;

const shortcuts = {
  open: { key: 'o', code: 'KeyO', command: true },
  save: { key: 's', code: 'KeyS', command: true },
  close: { key: 'w', code: 'KeyW', command: true },
  next: { key: 'Tab', code: 'Tab', command: true },
  previous: { key: 'Tab', code: 'Tab', command: true, shift: true },
  /** Answers the "Unsaved changes" dialog with Don't Save. */
  discard: { key: 'd', code: 'KeyD' },
  darken: { key: 'F1', code: 'F1', command: true, shift: true },
  lighten: { key: 'F2', code: 'F2', command: true, shift: true },
} as const satisfies Record<string, KeyPress>;

/**
 * What every unanswered shortcut reports. A box in the editor, such as "Embedded Profile Mismatch" for a picture whose
 * colour profile is not the working one, takes the keyboard until it is answered.
 */
const busy = 'PhotoCraft did not answer the open request in time. Keep its tab visible.';
/** Time for PhotoCraft to draw a few frames after a change. */
const settleMs = 400;
/** Time for PhotoCraft to take one shortcut before the same one comes again. */
const keyGapMs = 100;
/** The menu, the tool's options and the document tabs under them, in CSS pixels. */
const tabsHeight = 96;

const photoTabs = (view: EditorView, canvas: () => Promise<HTMLElement>): EditorTabs => ({
  look: async () => tabStrip(view, await canvas() as HTMLCanvasElement, tabsHeight),
  press: async way => {
    pressKey(view, await canvas(), shortcuts[way]);
    await pause(settleMs);
  },
});

export function photoPage(view: EditorView, stepCount?: number) {
  const extra = Math.min(6, (stepCount ?? 1) - 1) * 5_000;
  const timeout = 'PhotoCraft did not answer. The PhotoCraft edit took too long. Send it in smaller edits.';
  const canvas = (ms = 30_000) => until(() => {
    const page = view.document;
    if (page.getElementById('photocraft_stopped')?.hidden === false) throw new Error('PhotoCraft has stopped. Reload Studio.');
    return page.getElementById('photocraft_loading') ? undefined : page.getElementById('photocraft_canvas') ?? undefined;
  }, 'PhotoCraft is still loading. Try again in a moment.', ms);
  const tabs = photoTabs(view, canvas);
  const page = {
    tabs,
    /** True once the canvas is there to take a file, false when PhotoCraft stops or does not get there in `ms`. */
    loaded: (ms: number) => canvas(ms).then(() => true, () => false),
    async open({ name, bytes }: EditorDocument) {
      const target = await canvas();
      const file = new view.File([new Uint8Array(bytes)], name);
      await chooseFile(view, { ask: () => pressKey(view, target, shortcuts.open), file, ms: 15_000 + extra, blocked: stepCount ? timeout : busy });
      await pause(settleMs);
    },
    /** Press on its screen and picture it, so a box it shows can be read and answered. */
    screen: async (inputs: readonly EditorInput[]) => editorScreen(view, await canvas() as HTMLCanvasElement, inputs),
    boxed: unanswered,
    /**
     * Its Darken and Lighten Interface shortcuts step through four brightnesses and stop at the ends, so three presses
     * reach Pro (Dark) or Pro (Light) from any of them, with no dialog, document change or undo step. Pro (Light) draws
     * its bars near white, so light is one step back from there, its Medium Light grey.
     */
    async brightness(scheme: ColorScheme) {
      const target = await canvas();
      const keys = scheme === 'light'
        ? [shortcuts.lighten, shortcuts.lighten, shortcuts.lighten, shortcuts.darken]
        : [shortcuts.darken, shortcuts.darken, shortcuts.darken];
      for (const key of keys) {
        pressKey(view, target, key);
        await pause(keyGapMs);
      }
    },
    async save(): Promise<EditorDocument> {
      const target = await canvas();
      // PhotoCraft serializes the PSD before offering the download. A swap can need two saves within one server call.
      return captureDownload(view, { ask: () => pressKey(view, target, shortcuts.save), ms: 30_000 + extra,
        blocked: stepCount ? timeout : 'PhotoCraft did not answer the save request within 30 seconds. Check the open document before trying again.' });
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
  return { ...page, beside: besideInTabs(tabs, page) } satisfies DocumentPage;
}
