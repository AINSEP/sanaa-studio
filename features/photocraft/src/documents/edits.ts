import { Refusal, type EditorDocumentPort, type EditorDocument } from '@sanaa/contracts';
import type { EditedDocument } from '../../contracts.js';
import type { AnyEngineStep, PhotoEngine } from '../ports.js';

type Edit = { engine: PhotoEngine; editor: EditorDocumentPort; steps: readonly AnyEngineStep[]; signal: AbortSignal };
/** What one AI edit replaced, so it can be taken back while nothing else has changed the document. */
export type Undo = { name: string; before: Uint8Array; after: string };

const attempts = 3;
export async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Apply the steps to the open document: save it, edit the copy with its layers, and swap it in only while the editor
 * still holds what was saved. A newer document (the owner kept working) gets the edit redone on top of it.
 */
export async function editOpenDocument({ engine, editor, steps, signal }: Edit): Promise<{ result: EditedDocument; undo: Undo }> {
  let current = await editor.save();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = await engine.document({ bytes: current.bytes, steps, signal });
    const swap = await editor.replace({ expected: await digest(current.bytes), next: { name: current.name, bytes: result.bytes } });
    if (swap.replaced) return { result, undo: { name: current.name, before: current.bytes, after: await digest(swap.saved.bytes) } };
    current = sameDocument(current, swap.current);
  }
  throw new Refusal('unavailable', 'The document kept changing while the edit ran, so nothing was replaced. Try again when the owner pauses.');
}

/** An edit is never carried over to another document the owner switched to. */
function sameDocument(before: EditorDocument, now: EditorDocument) {
  if (now.name === before.name) return now;
  throw new Refusal('unavailable', 'A different document became active (' + now.name + '), so nothing was replaced.');
}

/** Put back the document as it was before the last AI edit, unless it has changed since. */
export async function revertOpenDocument(editor: EditorDocumentPort, undo: Undo) {
  const swap = await editor.replace({ expected: undo.after, next: { name: undo.name, bytes: undo.before } });
  if (!swap.replaced) throw new Refusal('unavailable', 'The document changed after the last AI edit, so it was left as it is.');
}
