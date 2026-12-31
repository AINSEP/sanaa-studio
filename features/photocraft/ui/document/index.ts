import { type ColorScheme, type EditorDocumentPort, swapDocument } from '@sanaa/contracts';
import { editorLoadMs, type EditorView, frameView, holdInput, pageCalls } from '@sanaa/contracts/browser';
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
    save: () => run(page => page.save()),
    screen: inputs => run(page => page.screen(inputs)),
    replace: request => run(async (_, view) => {
      const release = holdInput(view);
      try { return await swapDocument(photoPage(view, request.stepCount), request); }
      finally { release(); }
    }),
  };
}
