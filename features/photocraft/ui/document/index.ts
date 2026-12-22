import { type EditorDocumentPort, editorLoadMs, type EditorView, frameView, pageCalls, swapDocument } from '@sanaa/contracts';
import { photoPage, type PhotoPage } from './page.js';
import { shield } from './shield.js';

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
  return {
    loaded: async () => !!frame.contentWindow && photoPage(frame.contentWindow as EditorView).loaded(editorLoadMs),
    open: next => run(page => page.open(next)),
    save: () => run(page => page.save()),
    replace: request => run(async (page, view) => {
      const release = shield(view);
      try { return await swapDocument(page, request); }
      finally { release(); }
    }),
  };
}
