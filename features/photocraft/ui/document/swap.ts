import type { EditorDocument, ReplaceRequest, ReplaceResult } from '@sanaa/contracts';

/** The three things swapping needs from an editor page. Closing before opening keeps one tab per round trip. */
export type DocumentPage = { open(document: EditorDocument): Promise<unknown>; save(): Promise<EditorDocument>; close(): Promise<unknown> };

/** Swap the active document for `next` if it still is the one the caller edited; otherwise hand back what is there now. */
export async function swapDocument(page: DocumentPage, { expected, next }: ReplaceRequest): Promise<ReplaceResult> {
  const current = await page.save();
  if (await digest(current.bytes) !== expected) return { replaced: false, current };
  await page.close();
  return { replaced: true, saved: await openOrRestore(page, next, current) };
}

async function openOrRestore(page: DocumentPage, next: EditorDocument, previous: EditorDocument) {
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
