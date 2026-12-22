import { swapDocument, type EditorDocumentPort } from '@sanaa/contracts';
import { watchHome } from './home.js';
import { photoPage, type PhotoPage } from './page.js';
import { shield } from './shield.js';

/** Studio's own wait for an editor to load. */
const loadMs = 120_000;

/**
 * The document open in one embedded PhotoCraft. Calls run one at a time, only while the owner can see the tab (the
 * editor draws, and so reads keys, only then), and give the keyboard focus back afterwards.
 */
export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  let queue: Promise<unknown> = Promise.resolve();
  function run<T>(work: (page: PhotoPage, view: Window & typeof globalThis) => Promise<T>) {
    const result = queue.then(async () => {
      const view = frame.contentWindow as (Window & typeof globalThis) | null;
      if (!view) throw new Error('The editor is not open.');
      if (document.visibilityState !== 'visible') throw new Error('The Studio tab is hidden. Keep it visible and try again.');
      const focused = document.activeElement;
      try { return await work(photoPage(view), view); }
      finally { if (focused instanceof HTMLElement && focused !== frame) focused.focus(); }
    });
    queue = result.catch(() => undefined);
    return result;
  }
  return {
    loaded: async () => !!frame.contentWindow && photoPage(frame.contentWindow as Window & typeof globalThis).loaded(loadMs),
    watch: events => watchHome(frame, place => events.panel?.(place)),
    open: next => run(page => page.open(next)),
    save: () => run(page => page.save()),
    replace: request => run(async (page, view) => {
      const release = shield(view);
      try { return await swapDocument(page, request); }
      finally { release(); }
    }),
  };
}
