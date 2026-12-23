import { appendHistory } from '@sanaa/command-history';
import { document, Refusal, type CanvasDocument } from '@sanaa/contracts';
import { z } from 'zod';
import type { RevisionRef } from './edit.js';
import type { CanvasRepo } from './ports.js';

export const historyLimit = 50;
const command = z.enum(['legacy', 'artboard.add', 'artboard.resize_copy', 'artboard.delete', 'engine.set', 'layer.add', 'layer.transform', 'layer.order',
  'layer.set_font', 'layer.resize_rules.set', 'layer.style', 'layers.pose', 'ink.edit', 'svg.import', 'path.boolean', 'layer.flags', 'layer.text',
  'layers.delete', 'layers.nudge', 'layers.paste', 'layers.duplicate', 'layers.arrange', 'media.relink', 'batch']);
export type CanvasCommand = z.infer<typeof command>;
export const historyEntry = z.object({ command, revision: z.number().int() });
const entry = historyEntry.extend({ before: document, after: document });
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

export function historyActions(repo: CanvasRepo, get: Get) {
  async function step(input: RevisionRef, direction: 'undo' | 'redo') {
    const current = await get(input.documentId);
    checkRevision(current, input.revision);
    const history = await repo.history(current.id);
    const [from, to] = direction === 'undo' ? [history.past, history.future] : [history.future, history.past];
    const value = from.pop();
    if (!value) throw new Refusal('not_found', 'This canvas has no edit to ' + direction + '.');
    to.push(value);
    const payload = direction === 'undo' ? value.before : value.after;
    return saveRevision(repo, { next: { ...payload, revision: current.revision + 1 }, expected: current.revision, history });
  }
  return {
    async historyList(input: { documentId: string }) {
      await get(input.documentId);
      const { past, future } = await repo.history(input.documentId);
      const summary = ({ command, revision }: z.infer<typeof entry>) => ({ command, revision });
      return { undo: past.reverse().map(summary), redo: future.reverse().map(summary), limit: historyLimit };
    },
    undo: (input: RevisionRef) => step(input, 'undo'),
    redo: (input: RevisionRef) => step(input, 'redo'),
  };
}
