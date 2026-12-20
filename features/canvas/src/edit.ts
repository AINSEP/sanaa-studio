import { studioLimits } from '@sanaa/contracts';
import { document, Refusal, requireFound, type Artboard, type CanvasDocument, type Layer } from '@sanaa/contracts';
import type { CanvasDeps } from './ports.js';

import { checkRevision, record, saveRevision, type CanvasCommand } from './history.js';

export type BoardRef = { documentId: string; artboardId: string };
export type Change = BoardRef & { revision: number };
export type RevisionRef = { documentId: string; revision: number };
export type Edit = (input: Change, apply: (board: Artboard) => Promise<void> | void, command: CanvasCommand) => Promise<CanvasDocument>;

export function requireBoard(doc: CanvasDocument, id: string) {
  return requireFound(doc.pages.flatMap(page => page.artboards).find(board => board.id === id), 'Artboard not found.');
}

export function createMutator(deps: CanvasDeps, get: (id: string) => Promise<CanvasDocument>) {
  return async (input: RevisionRef, apply: (doc: CanvasDocument) => Promise<void> | void, command: CanvasCommand) => {
    const before = await get(input.documentId);
    checkRevision(before, input.revision);
    const draft = structuredClone(before);
    await apply(draft);
    const after = document.parse(draft);
    if (JSON.stringify(before) === JSON.stringify(after)) return before;
    const next = { ...after, revision: before.revision + 1 };
    const history = record(await deps.documents.history(before.id), { command, before, after: next });
    return saveRevision(deps.documents, { next, expected: before.revision, history });
  };
}

export function appendLayers(board: Artboard, layers: readonly Layer[]) {
  if (board.layers.length + layers.length > studioLimits.canvasLayers) throw new Refusal('conflict', 'This artboard has reached its layer limit.');
  const ids = [...board.layers, ...layers].map(layer => layer.id);
  if (new Set(ids).size < ids.length) throw new Refusal('conflict', 'That layer ID is already in use.');
  board.layers.push(...layers);
}
