import { documentDigest, type DocumentPage, type EditorDocument } from '../editor-document.js';
import type { EditorView } from './editor-page.js';
import { pause } from './rfd-chooser.js';

/*
 * For an editor that keeps several documents in tabs and has no way to say so. Studio can press its shortcuts for the
 * next and the previous tab, and see whether the strip of tabs it draws has changed.
 */

/** `look` is the strip of tabs as it is drawn now. */
export type EditorTabs = { look(): Promise<string>; press(way: 'next' | 'previous'): Promise<unknown> };

const looks = 10;

/**
 * The top `height` CSS pixels of the editor, where its tabs are. The canvas can only be read in the frame that drew it,
 * so ask for a frame and read after it; a canvas read at another time is one flat colour.
 */
export async function tabStrip(view: EditorView, canvas: HTMLCanvasElement, height: number) {
  const rows = Math.round(canvas.height * height / canvas.clientHeight);
  for (let attempt = 0; attempt < looks; attempt += 1) {
    // Any input makes these editors draw again; a modifier on its own does nothing else.
    canvas.dispatchEvent(new view.KeyboardEvent('keyup', { key: 'Shift', code: 'ShiftLeft', bubbles: true }));
    const drawn = await new Promise<string | undefined>(resolve => view.requestAnimationFrame(() => view.requestAnimationFrame(() => {
      const copy = view.document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = rows;
      const context = copy.getContext('2d', { willReadFrequently: true });
      context?.drawImage(canvas, 0, 0);
      const data = context?.getImageData(0, 0, copy.width, rows).data;
      const pixels = data && new Uint32Array(data.buffer);
      resolve(pixels?.some(pixel => pixel !== pixels[0]) ? copy.toDataURL() : undefined);
    })));
    if (drawn) return drawn;
    await pause(100);
  }
  throw new Error('The editor does not show its tabs.');
}

/** Whether the document in front is the only one: then the next tab is the same one. Another one is left again. */
export async function onlyTab({ look, press }: EditorTabs) {
  const front = await look();
  await press('next');
  if (await look() === front) return true;
  await press('previous');
  return false;
}

/** How a swap keeps the one open document until the edited one is open beside it. See `DocumentPage.beside`. */
export function besideInTabs(tabs: EditorTabs, page: Pick<DocumentPage, 'close'>): NonNullable<DocumentPage['beside']> {
  return {
    only: () => onlyTab(tabs).catch(() => false),
    async closePrevious() {
      const edited = await tabs.look();
      await tabs.press('previous');
      if (await tabs.look() === edited) return false;
      await page.close();
      return true;
    },
  };
}

/**
 * Close the tab before this one if it still holds just `previous`. The owner can have worked and opened others since, so
 * it is saved to compare it, and any other document stays.
 */
export async function closeHeld(tabs: EditorTabs, page: Pick<DocumentPage, 'save' | 'close'>, previous: EditorDocument) {
  const front = await tabs.look();
  await tabs.press('previous');
  if (await tabs.look() === front) return;
  const found = await page.save().catch(() => undefined);
  if (found?.name === previous.name && await documentDigest(found.bytes) === await documentDigest(previous.bytes)) await page.close();
  else await tabs.press('next');
}
