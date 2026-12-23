import { z } from 'zod';

const value = z.union([z.number(), z.string(), z.array(z.string())]);
/**
 * What an approval card says instead of bare ids. `sentence` is an English catalog key whose `{slot}` markers are filled
 * from `values`: a number is Studio's own word, a string is the owner's text and is shown apart from Studio's words.
 * `complete` is true when the sentence states everything in the input. Only the owner's cards receive this.
 */
export const approvalSentence = z.strictObject({ sentence: z.string(), values: z.record(z.string(), value), complete: z.boolean() });
export type ApprovalSentence = z.infer<typeof approvalSentence>;

/** A tool's account of one call: the sentence, and which input keys it states in full. */
export type ApprovalSubject = Pick<ApprovalSentence, 'sentence' | 'values'> & { covers: readonly string[] };

const lookupMs = 2000;
/** Reads a record for a sentence. A missing, failing or slow read gives undefined, so it never holds up an approval. */
export async function lookUp<T>(read: () => T | Promise<T>): Promise<Awaited<T> | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>(resolve => { timer = setTimeout(resolve, lookupMs, undefined); });
  try {
    return await Promise.race([Promise.resolve().then(read), late]);
  } catch {
    // The card says the record could not be looked up. The error is not reported, because it can quote the record.
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** The card for a record Studio could not read. It covers nothing, so the raw input starts open. */
export function unread(sentence: string, id: string): ApprovalSubject {
  return { sentence, values: { id }, covers: [] };
}
