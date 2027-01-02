import { type ColorScheme, type EditorDocument, type EditorDocumentPort, swapDocument } from '@sanaa/contracts';
import { closeHeld, editorLoadMs, type EditorView, frameView, holdInput, onlyTab, pageCalls } from '@sanaa/contracts/browser';
import { watchHome } from './home.js';
import { photoPage, type PhotoPage } from './page.js';

/**
 * The document open in one embedded PhotoCraft. Calls run one at a time, only while the owner can see the tab (the
 * editor draws, and so reads keys, only then), and give the keyboard focus back afterwards.
 */
export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const calls = pageCalls(frame);
  const run = <T>(work: (page: PhotoPage, view: EditorView) => Promise<T>) => calls(() => {
    const view = frameView(frame);
    return work(photoPage(view), view);
  });
  // PhotoCraft has no theme command for a web page, and starts every visit in its dark Pro theme.
  let asked: ColorScheme | undefined = 'dark';
  /** What an edit replaced, while a box over the edited document keeps Studio from closing it. */
  let behind: EditorDocument | undefined;
  return {
    theme: async scheme => {
      if (scheme === asked) return;
      // Noted before the keys are pressed: Studio can turn back while they still are.
      asked = scheme;
      await run(page => page.brightness(scheme)).catch((error: unknown) => { asked = undefined; throw error; });
    },
    loaded: async () => !!frame.contentWindow && photoPage(frame.contentWindow as EditorView).loaded(editorLoadMs),
    watch: events => watchHome(frame, place => events.panel?.(place)),
    open: next => run(page => page.open(next)),
    save: () => run(async page => {
      const saved = await page.save();
      const previous = behind;
      behind = undefined;
      // It saves again, so the box is gone.
      if (previous) await closeHeld(page.tabs, page, previous).catch(() => undefined);
      return saved;
    }),
    others: () => run(async page => !await onlyTab(page.tabs)),
    screen: inputs => run(page => page.screen(inputs)),
    replace: request => run(async (_, view) => {
      const release = holdInput(view);
      const page = photoPage(view, request.stepCount);
      try { return await swapDocument({ ...page, beside: { ...page.beside, held: previous => { behind = previous; } } }, request); }
      finally { release(); }
    }),
  };
}
