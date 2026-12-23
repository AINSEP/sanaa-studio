import { appendHistory } from '@sanaa/command-history';
import { artboard, canvasPage, document, Refusal, studioLimits, type CanvasDocument, type Layer } from '@sanaa/contracts';
import { z } from 'zod';
import type { RevisionRef } from './edit.js';
import type { CanvasRepo } from './ports.js';

export const historyLimit = 50;
const command = z.enum(['legacy', 'artboard.add', 'artboard.resize_copy', 'artboard.delete', 'engine.set', 'layer.add', 'layer.transform', 'layer.order',
  'layer.set_font', 'layer.resize_rules.set', 'layer.style', 'layers.pose', 'ink.edit', 'svg.import', 'path.boolean', 'layer.flags', 'layer.text',
  'layers.delete', 'layers.nudge', 'layers.paste', 'layers.duplicate', 'layers.arrange', 'media.relink', 'batch']);
export type CanvasCommand = z.infer<typeof command>;
export const historyEntry = z.object({ command, revision: z.number().int() });
// Old snapshots keep their layer data untouched until it is restored.
const storedBoard = artboard.extend({
  layers: z.custom<Layer[]>(value => Array.isArray(value) && value.length <= studioLimits.canvasLayers &&
    value.every(layer => layer !== null && typeof layer === 'object' && !Array.isArray(layer))),
});
const storedPage = canvasPage.extend({ artboards: z.array(storedBoard).max(studioLimits.canvasArtboards) });
export const storedDocument = document.extend({ pages: z.array(storedPage).max(studioLimits.canvasPages) });
const entry = historyEntry.extend({ before: storedDocument, after: storedDocument });
export const storedHistory = z.object({ past: z.array(entry).max(historyLimit), future: z.array(entry).max(historyLimit) });
export type StoredHistory = z.infer<typeof storedHistory>;
export const emptyHistory: StoredHistory = { past: [], future: [] };
type Get = (id: string) => Promise<CanvasDocument>;

export function checkRevision(doc: CanvasDocument, expected: number) {
  if (doc.revision !== expected) throw new Refusal('conflict', 'The canvas changed. Read its current revision and retry.');
}

export async function saveRevision(repo: CanvasRepo, required: { next: CanvasDocument; expected: number; history: StoredHistory }) {
  if (!await repo.commit(required)) throw new Refusal('conflict', 'The canvas changed before this edit could be saved.');
  return required.next;
}

export function record(history: StoredHistory, input: { command: CanvasCommand; before: CanvasDocument; after: CanvasDocument }): StoredHistory {
  return appendHistory(history, { ...input, revision: input.after.revision }, {
    // The SQL codec measures the shared layers and entries together.
    entryLimit: historyLimit, byteLimit: Number.MAX_SAFE_INTEGER,
    measureEntry: () => 0,
    stackOverhead: () => 0,
  });
}

function hasDuplicateLayers(doc: CanvasDocument) {
  return doc.pages.some(page => page.artboards.some(board => new Set(board.layers.map(layer => layer.id)).size !== board.layers.length));
}

export function historyActions(repo: CanvasRepo, get: Get) {
  async function step(input: RevisionRef, direction: 'undo' | 'redo') {
    const current = await get(input.documentId);
    checkRevision(current, input.revision);
    const history = await repo.history(current.id);
    const [from, to] = direction === 'undo' ? [history.past, history.future] : [history.future, history.past];
    const value = from.at(-1);
    if (!value) throw new Refusal('not_found', 'This canvas has no edit to ' + direction + '.');
    const payload = direction === 'undo' ? value.before : value.after;
    const checked = document.safeParse({ ...payload, revision: current.revision + 1 });
    if (!checked.success || checked.data.id !== current.id || hasDuplicateLayers(checked.data)) {
      throw new Refusal('invalid_input', 'The saved canvas history contains a damaged snapshot.');
    }
    from.pop();
    to.push(value);
    return saveRevision(repo, { next: checked.data, expected: current.revision, history });
  }
  return {
    async historyList(input: { documentId: string }) {
      await get(input.documentId);
      const { past, future } = await repo.history(input.documentId);
      const summary = ({ command, revision }: z.infer<typeof entry>) => ({ command, revision });
      return { undo: past.toReversed().map(summary), redo: future.toReversed().map(summary), limit: historyLimit };
    },
    undo: (input: RevisionRef) => step(input, 'undo'),
    redo: (input: RevisionRef) => step(input, 'redo'),
  };
}
