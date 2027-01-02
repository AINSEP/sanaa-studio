import { documentDigest, type EditorDocument, type EditorDocumentPort, swapDocument, type Unchanged } from '@sanaa/contracts';
import { onlyTab, pageCalls } from '@sanaa/contracts/browser';
import { pdfPage, type PdfPage } from './bridge.js';

/** The last bytes PdfCraft handed over, and how many edits it had reported by then. */
type Handed = { name: string; digest: string; edits: number };

/**
 * The document open in one embedded PdfCraft. Calls run one at a time, only while the owner can see the tab (the
 * editor draws, and so reads keys, only then), and give the keyboard focus back afterwards.
 */
export function createEditorDocument(frame: HTMLIFrameElement): EditorDocumentPort {
  const page = pdfPage(frame);
  const run = pageCalls(frame);
  let last: Handed | undefined;
  const tracked: PdfPage = { ...page, save: async () => {
    const saved = await page.save();
    last = { name: saved.name, digest: await documentDigest(saved.bytes), edits: page.changes().edits };
    return saved;
  } };
  return {
    open: next => run(async () => { await tracked.open(next); }),
    save: () => run(() => tracked.save()),
    others: () => run(async () => !await onlyTab(page.tabs)),
    replace: request => run(() => swapDocument(tracked, request, untouched(page, last))),
    watch: events => page.watch(events),
    loaded: () => page.loaded(),
  };
}

/**
 * PdfCraft may write one document differently each time, so equal bytes are enough but not required: it is also
 * unchanged when the caller edited the bytes handed over last and PdfCraft has reported no edit since.
 */
function untouched(page: PdfPage, handed: Handed | undefined): Unchanged {
  return async (current: EditorDocument, expected) => {
    if (await documentDigest(current.bytes) === expected) return true;
    const { edits, dirty } = page.changes();
    return handed?.digest === expected && handed.name === current.name && handed.edits === edits && !dirty;
  };
}
