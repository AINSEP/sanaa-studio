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
};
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
