import type { EditorDocument, EditorDocumentPort, ReplaceRequest, ReplaceResult } from '@sanaa/contracts';
import { photoPage, type PhotoPage } from './page.js';
import { shield } from './shield.js';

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
    open: next => run(page => page.open(next)),
    save: () => run(page => page.save()),
    replace: request => run(async (page, view) => {
      const release = shield(view);
      try { return await replace(page, request); }
      finally { release(); }
    }),
  };
}

/** Swap the active document for `next` if it still is the one the caller edited; otherwise hand back what is there now. */
async function replace(page: PhotoPage, { expected, next }: ReplaceRequest): Promise<ReplaceResult> {
  const current = await page.save();
  if (await digest(current.bytes) !== expected) return { replaced: false, current };
  await page.close();
  return { replaced: true, saved: await openOrRestore(page, next, current) };
}

async function openOrRestore(page: PhotoPage, next: EditorDocument, previous: EditorDocument) {
  try {
    await page.open(next);
    return await page.save();
  } catch (error) {
    await page.open(previous);
    throw error;
  }
}

async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
