import { documentDigest, type EditorDocument, type ReplaceRequest, type ReplaceResult } from '@sanaa/contracts';

/** The three things swapping needs from an editor page. Closing before opening keeps one tab per round trip. */
export type DocumentPage = { open(document: EditorDocument): Promise<unknown>; save(): Promise<EditorDocument>; close(): Promise<unknown> };

/** Swap the active document for `next` if it still is the one the caller edited; otherwise hand back what is there now. */
export async function swapDocument(page: DocumentPage, { expected, next }: ReplaceRequest): Promise<ReplaceResult> {
  const current = await page.save();
  if (await documentDigest(current.bytes) !== expected) return { replaced: false, current };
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
