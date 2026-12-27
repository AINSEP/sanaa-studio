import { artboard, canvasPage, document, Refusal, studioLimits, type CanvasDocument, type Layer } from '@sanaa/contracts';
import { z } from 'zod';
import { historyEntry, historyLimit, storedHistory, type StoredHistory } from '../../history.js';

const board = artboard.extend({ layers: z.array(z.number().int().nonnegative()).max(studioLimits.canvasLayers) });
const page = canvasPage.extend({ artboards: z.array(board).max(studioLimits.canvasArtboards) });
const snapshot = document.extend({ pages: z.array(page).max(studioLimits.canvasPages) });
const edit = historyEntry.extend({ before: snapshot, after: snapshot });
const encodedHistory = z.strictObject({
  v: z.literal(2), parts: z.custom<Layer[]>(Array.isArray), past: z.array(edit).max(historyLimit), future: z.array(edit).max(historyLimit),
});

/** How much history one document keeps. A document of ten thousand layers still has many steps to undo. */
const budget = 128_000_000;
const envelopeBytes = Buffer.byteLength('{"v":2,"parts":[],"past":[],"future":[]}');

export function damagedHistory() {
  return new Refusal('invalid_input', 'The saved canvas history is damaged.');
}

export function decodeHistory(value: unknown): StoredHistory {
  if (!(value && typeof value === 'object' && ('v' in value || 'parts' in value))) return storedHistory.parse(value);
  const { parts, past, future } = encodedHistory.parse(value);
  function expand(doc: z.infer<typeof snapshot>): CanvasDocument {
    return { ...doc, pages: doc.pages.map(page => ({ ...page, artboards: page.artboards.map(board => ({
      ...board, layers: board.layers.map(index => {
        const part = parts[index];
        if (part === undefined) throw new Refusal('invalid_input', 'The saved canvas history refers to a missing layer.');
        return part;
      }),
    })) })) };
  }
  const restore = ({ before, after, ...metadata }: z.infer<typeof edit>) => ({ ...metadata, before: expand(before), after: expand(after) });
  return { past: past.map(restore), future: future.map(restore) };
}

function collectParts() {
  const byObject = new Map<Layer, number>();
  const byText = new Map<string, number>();
  const texts: string[] = [];
  let bytes = 0;

  function index(layer: Layer): number {
    const known = byObject.get(layer);
    if (known !== undefined) return known;
    const text = JSON.stringify(layer);
    let part = byText.get(text);
    if (part === undefined) {
      part = texts.length;
      bytes += Buffer.byteLength(text) + Number(part > 0);
      texts.push(text);
      byText.set(text, part);
    }
    byObject.set(layer, part);
    return part;
  }

  return { index, texts, get bytes() { return bytes; } };
}

export function encodeHistory(history: StoredHistory, revision: number): string {
  const parts = collectParts();
  function pack(doc: CanvasDocument): z.infer<typeof snapshot> {
    return { ...doc, pages: doc.pages.map(page => ({ ...page, artboards: page.artboards.map(board => ({
      ...board, layers: board.layers.map(parts.index),
    })) })) };
  }
  const encode = ({ before, after, ...edit }: StoredHistory['past'][number]) =>
    JSON.stringify({ ...edit, before: pack(before), after: pack(after) });

  // Only a new edit can evict history. Moving the cursor preserves both stacks.
  const appended = history.past.at(-1)?.revision === revision && history.future.length === 0;
  const past = encodePast(history.past, { encode, parts, limit: appended ? budget : Infinity });
  const future = history.future.map(encode);
  return `{"v":2,"parts":[${parts.texts.join(',')}],"past":[${past.join(',')}],"future":[${future.join(',')}]}`;
}

type PastEncoder = {
  encode(edit: StoredHistory['past'][number]): string;
  parts: ReturnType<typeof collectParts>;
  limit: number;
};

function encodePast(edits: StoredHistory['past'], { encode, parts, limit }: PastEncoder): string[] {
  const entries: string[] = [];
  let bytes = envelopeBytes;
  // Intern newest first so rejecting an older step only discards the parts it added.
  for (const edit of edits.slice().reverse()) {
    const retainedParts = parts.texts.length;
    const text = encode(edit);
    bytes += Buffer.byteLength(text) + Number(entries.length > 0);
    if (entries.length > 0 && bytes + parts.bytes > limit) {
      parts.texts.length = retainedParts;
      break;
    }
    entries.push(text);
  }
  return entries.reverse();
}
