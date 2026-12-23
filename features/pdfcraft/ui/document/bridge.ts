import { type DocumentPage, type EditorDocument, type EditorDocumentEvents } from '@sanaa/contracts';
import { chooseFile, frameView, hostPage, type HostPage, type KeyPress, pressKey } from '@sanaa/contracts/browser';

/*
 * Everything Studio knows about PdfCraft's page. It is opened with `?host=parent`, PdfCraft's documented embedding
 * mode: it reports itself ready, posts the bytes of every Save and says when the document has unsaved edits. It takes no
 * message asking for a save or a close, so those are its own shortcuts. Opening is its own shortcut too: the
 * `pdfcraft:open` message puts every file after the first in a background tab, while File > Open shows it in front.
 */

type State = { frame: HTMLIFrameElement; host: HostPage; events?: EditorDocumentEvents };
export type PdfPage = DocumentPage & Pick<HostPage, 'loaded' | 'changes' | 'watch'>;

/** PdfCraft does not confirm a close or an open: this is how long a new frame takes to show either. */
const settleMs = 600;
/** How often to look again for an opened document that is not in front yet. */
const openLooks = 3;
const noOpen = 'PdfCraft did not open the file. Close any open dialog in the editor, answer any password prompt and keep its tab visible.';
const shortcuts = {
  open: { key: 'o', code: 'KeyO', command: true },
  save: { key: 's', code: 'KeyS', command: true },
  close: { key: 'w', code: 'KeyW', command: true },
} as const satisfies Record<string, KeyPress>;

export function pdfPage(frame: HTMLIFrameElement): PdfPage {
  const host = hostPage(frame, { label: 'PdfCraft', prefix: 'pdfcraft', documents: /\.pdf$/i });
  const state: State = { frame, host };
  return {
    loaded: host.loaded,
    open: async document => {
      await host.loaded();
      await open(state, document);
    },
    save: () => save(state),
    close: async () => {
      press(state, shortcuts.close);
      await host.wait(settleMs);
    },
    changes: host.changes,
    watch: events => {
      state.events = events;
      return host.watch(events);
    },
  };
}

async function open(state: State, document: EditorDocument) {
  const view = frameView(state.frame);
  const file = new view.File([new Uint8Array(document.bytes)], document.name, { type: 'application/pdf' });
  await chooseFile(view, { ask: () => press(state, shortcuts.open), file, blocked: noOpen });
  // Looking for the file saves what is in front, so a failed look can leave hand edits marked saved and not filed.
  const unfiled = state.host.changes().dirty;
  await confirmFront(state, document).catch((error: unknown) => {
    if (unfiled) state.events?.changed();
    throw error;
  });
}

/** Save what is in front, until it is the document just opened: the same name and the same bytes. */
async function confirmFront(state: State, opened: EditorDocument) {
  for (let look = 1; look <= openLooks; look += 1) {
    await state.host.wait(settleMs);
    const front = await save(state).catch(() => { throw new Error(noOpen); });
    if (sameDocument(front, opened)) return;
  }
  throw new Error(noOpen);
}

/** PdfCraft names what it saves with a `.pdf` ending, and writes an unedited document back byte for byte. */
function sameDocument(front: EditorDocument, opened: EditorDocument) {
  const stem = (name: string) => name.replace(/\.pdf$/i, '');
  return stem(front.name) === stem(opened.name) && front.bytes.length === opened.bytes.length
    && front.bytes.every((byte, at) => byte === opened.bytes[at]);
}

const save = (state: State) => state.host.file(() => press(state, shortcuts.save));

function press(state: State, key: KeyPress) {
  const view = frameView(state.frame);
  const canvas = view.document.getElementById('pdfcraft');
  if (!canvas) throw new Error('PdfCraft is still loading.');
  pressKey(view, canvas, key);
}
