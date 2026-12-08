import { useRef } from 'react';
import type { CanvasDocument, CanvasInteraction, Layer } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { field } from '../shared/controls.js';
import type { Target } from './canvas-edit-model.js';

type Options = {
  session: Session; target: Target; interaction: CanvasInteraction;
  save(result: Promise<unknown>): Promise<unknown>;
  confirmed: { current?: CanvasDocument };
  readSelection(result: unknown): boolean;
};

export function useCanvasBasics({ session, target, interaction, save, confirmed, readSelection }: Options) {
  const { invoke } = session;
  const lane = useRef<Promise<unknown>>(Promise.resolve());
  const selected = { ...target, ids: interaction.selection };
  function nudge(dx: number, dy: number) {
    // Key repeat can outpace fetch. Rebase only this relative motion against the preceding acknowledged write.
    lane.current = lane.current.then(() => {
      const revision = confirmed.current?.id === target.documentId ? confirmed.current?.revision : undefined;
      return save(invoke('canvas.layers.nudge', { ...selected, revision: Math.max(target.revision ?? 0, revision ?? 0), dx, dy }));
    });
    return lane.current;
  }
  const revision = { documentId: target.documentId, revision: target.revision };
  const board = { documentId: target.documentId, artboardId: target.artboardId };
  return {
    undo: () => save(invoke('canvas.history.undo', revision)),
    redo: () => save(invoke('canvas.history.redo', revision)),
    copy: () => invoke('canvas.layers.copy', { ...board, ids: selected.ids }),
    paste: () => save(invoke('canvas.layers.paste', target)),
    duplicate: () => save(invoke('canvas.layers.duplicate', selected)),
    remove: () => save(invoke('canvas.layers.delete', selected)),
    arrange: (data: FormData) => save(invoke('canvas.layers.arrange', { ...selected, mode: field(data, 'arrange') })),
    selectAll: () => invoke('canvas.interaction.select_all', board).then(readSelection),
    clearSelection: () => invoke('canvas.interaction.set', { ...board, selection: [] }).then(readSelection),
    flags: (layer: Layer, next: { hidden?: boolean; locked?: boolean }) =>
      save(invoke('canvas.layer.flags', { ...target, id: layer.id, ...next })),
    dropLayer: (id: string, index: number) => save(invoke('canvas.layer.order', { ...target, id, index })),
    relink: (layer: Layer, data: FormData) =>
      save(invoke('canvas.media.relink', { ...target, id: layer.id, assetId: field(data, 'assetId') })),
    nudge,
  };
}
