import { z } from 'zod';

/** What an editor page can be asked to do with its open document, as frontend session capability IDs. */
export const editorCapability = { open: 'editor.open', save: 'editor.save', replace: 'editor.replace', saved: 'editor.saved' } as const;
export type EditorCapability = typeof editorCapability[keyof typeof editorCapability];

/** File bytes travel over plain HTTP, never through the session: a call names a transfer that holds or receives them. */
export const editorTransferPath = '/api/editor/transfers/';
export const editorConnectionPath = '/api/editor/connection';

/** A page reports which module and pinned version it has mounted, with its live session's bind token. */
export const editorConnection = z.strictObject({ moduleId: z.string().min(1).max(64), version: z.string().min(1).max(32), bindToken: z.string().min(1).max(200) });
export type EditorConnection = z.output<typeof editorConnection>;

const transfer = z.string().min(1).max(64);
const documentName = z.string().min(1).max(200);
export const editorRequest = {
  open: z.strictObject({ transfer, name: documentName }),
  save: z.strictObject({ reply: transfer }),
  saved: z.strictObject({ name: documentName }),
  replace: z.strictObject({ transfer, name: documentName, expected: z.string().regex(/^[0-9a-f]{64}$/), reply: transfer }),
};
export const editorReply = {
  open: z.object({}),
  save: z.object({ name: documentName }),
  saved: z.object({}),
  replace: z.object({ replaced: z.boolean(), name: documentName }),
};

export type EditorDocument = { name: string; bytes: Uint8Array };
export type ReplaceRequest = { expected: string; next: EditorDocument };
/** `saved` is the new document as the editor saves it; `current` is the newer document that was left alone. */
export type ReplaceResult = { replaced: true; saved: EditorDocument } | { replaced: false; current: EditorDocument };

/**
 * The active document of one editor. The page side implements it over the embedded editor; the server side implements it
 * over the page's session. `replace` swaps the document only if it still saves as the bytes with SHA-256 `expected`.
 */
export type EditorDocumentPort = {
  open(document: EditorDocument): Promise<void>;
  save(): Promise<EditorDocument>;
  replace(request: ReplaceRequest): Promise<ReplaceResult>;
  /** Page side only, for an editor that reports what happens in it. Returns how to stop listening. */
  watch?(events: EditorDocumentEvents): () => void;
  /** Page side only, for an editor that shows nothing while it loads: resolves once it has something to show. */
  loaded?(): Promise<unknown>;
};
/** Where the chat goes on an editor page: `over` the editor's own right-hand column, or `beside` a narrowed editor. */
export type EditorPanelPlace = 'over' | 'beside';
/**
 * `changed`: the owner edited by hand. `saveRequested`: the owner used the editor's own Save. `panel`: the editor's
 * right-hand column appeared (`over`) or went away (`beside`), for an editor that does not always show it.
 */
export type EditorDocumentEvents = { changed(): void; saveRequested(): void; panel?(place: EditorPanelPlace): void };
/** A page's document as the server holds it: `saved` tells the page the Library now has the document of that name. */
export type LiveEditorDocument = EditorDocumentPort & { saved(name: string): Promise<void> };
/** How a swap recognises the document it expects: the SHA-256 of its saved bytes. */
export async function documentDigest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
/** The server's view of editor pages. `connect` waits briefly for a page of this module at this engine version. */
export type LiveEditors = {
  connect(required: { moduleId: string; version: string; signal: AbortSignal }): Promise<LiveEditorDocument>;
};

/** The three things swapping needs from an editor page. Closing before opening keeps one tab per round trip. */
export type DocumentPage = { open(document: EditorDocument): Promise<unknown>; save(): Promise<EditorDocument>; close(): Promise<unknown> };
/** Whether the saved active document is still the one with SHA-256 `expected`. */
export type Unchanged = (current: EditorDocument, expected: string) => Promise<boolean>;

const sameBytes: Unchanged = async (current, expected) => await documentDigest(current.bytes) === expected;

/**
 * Swap the active document for `next` if it still is the one the caller edited; otherwise hand back what is there now.
 * An editor whose saves differ byte for byte says for itself what `unchanged` means.
 */
export async function swapDocument(page: DocumentPage, { expected, next }: ReplaceRequest, unchanged = sameBytes): Promise<ReplaceResult> {
  const current = await page.save();
  if (!await unchanged(current, expected)) return { replaced: false, current };
  await page.close();
  return { replaced: true, saved: await openOrRestore(page, next, current) };
}

/** Either way a failure leaves only the previous document open, so what the caller is told matches the screen. */
async function openOrRestore(page: DocumentPage, next: EditorDocument, previous: EditorDocument) {
  const restore = async (error: unknown): Promise<never> => {
    await page.open(previous);
    throw error;
  };
  await page.open(next).catch(restore);
  return page.save().catch(async (error: unknown) => {
    await page.close();
    return restore(error);
  });
}
