import { canvasShortcutTools, type Layer } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { field } from '../shared/controls.js';
import type { SaveCanvas, SaveSelection } from './canvas-save.js';

type Options = {
  session: Session; save: SaveCanvas; saveSelection: SaveSelection;
};

export function canvasBasics({ session, save, saveSelection }: Options) {
  const { invoke } = session;
  return {
    undo: () => save(({ documentId, revision }) => invoke(canvasShortcutTools.undo, { documentId, revision })),
    redo: () => save(({ documentId, revision }) => invoke(canvasShortcutTools.redo, { documentId, revision })),
    copy: () => saveSelection(({ documentId, artboardId }, ids) => invoke(canvasShortcutTools.copy, { documentId, artboardId, ids })),
    paste: () => save(next => invoke(canvasShortcutTools.paste, next)),
    duplicate: () => saveSelection((next, ids) => invoke(canvasShortcutTools.duplicate, { ...next, ids })),
    remove: () => saveSelection((next, ids) => invoke(canvasShortcutTools.delete, { ...next, ids })),
    arrange: (data: FormData) => saveSelection((next, ids) => invoke('canvas.layers.arrange', { ...next, ids, mode: field(data, 'arrange') })),
    flags: (layer: Layer, next: { hidden?: boolean; locked?: boolean }) =>
      save(latest => invoke('canvas.layer.flags', { ...latest, id: layer.id, ...next })),
    dropLayer: (id: string, index: number) => save(next => invoke('canvas.layer.order', { ...next, id, index })),
    relink: (layer: Layer, data: FormData) =>
      save(next => invoke('canvas.media.relink', { ...next, id: layer.id, assetId: field(data, 'assetId') })),
    nudge: (dx: number, dy: number) => saveSelection((next, ids) => invoke(canvasShortcutTools.left, { ...next, ids, dx, dy })),
  };
}
