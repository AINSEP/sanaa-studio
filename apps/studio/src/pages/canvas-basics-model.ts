import { canvasShortcutTools, type CanvasInteraction, type Layer } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { field } from '../shared/controls.js';
import { canvasView, type Target } from './canvas-edit-model.js';
import type { SaveCanvas } from './canvas-save.js';

type Options = {
  session: Session; target: Target; interaction: CanvasInteraction;
  save: SaveCanvas;
  readSelection(result: unknown): boolean;
};

export function canvasBasics({ session, target, interaction, save, readSelection }: Options) {
  const { invoke } = session;
  const ids = interaction.selection;
  const board = { documentId: target.documentId, artboardId: target.artboardId };
  return {
    undo: () => save(({ documentId, revision }) => invoke(canvasShortcutTools.undo, { documentId, revision })),
    redo: () => save(({ documentId, revision }) => invoke(canvasShortcutTools.redo, { documentId, revision })),
    copy: () => invoke(canvasShortcutTools.copy, { ...board, ids }),
    paste: () => save(next => invoke(canvasShortcutTools.paste, next)),
    duplicate: () => save(next => invoke(canvasShortcutTools.duplicate, { ...next, ids })),
    remove: () => save(next => invoke(canvasShortcutTools.delete, { ...next, ids })),
    arrange: (data: FormData) => save(next => invoke('canvas.layers.arrange', { ...next, ids, mode: field(data, 'arrange') })),
    selectAll: () => invoke(canvasShortcutTools.selectAll, { ...board, view: canvasView() }).then(readSelection),
    clearSelection: () => invoke(canvasShortcutTools.clear, { ...board, view: canvasView(), selection: [] }).then(readSelection),
    flags: (layer: Layer, next: { hidden?: boolean; locked?: boolean }) =>
      save(latest => invoke('canvas.layer.flags', { ...latest, id: layer.id, ...next })),
    dropLayer: (id: string, index: number) => save(next => invoke('canvas.layer.order', { ...next, id, index })),
    relink: (layer: Layer, data: FormData) =>
      save(next => invoke('canvas.media.relink', { ...next, id: layer.id, assetId: field(data, 'assetId') })),
    nudge: (dx: number, dy: number) => save(next => invoke(canvasShortcutTools.left, { ...next, ids, dx, dy })),
  };
}
