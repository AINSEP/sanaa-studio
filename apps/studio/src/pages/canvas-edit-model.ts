import { useContext, useEffect, useState } from 'react';
import { canvasInteraction, document as canvasDocument, type CanvasInteraction, type CanvasMode, type CanvasViewport } from '@sanaa/contracts';
import type { CanvasIntent } from '@sanaa/canvas/engine';
import { PageActive } from '../shell/page-slots.js';
import { field } from '../shared/controls.js';
import { useRead, type Session } from '../shared/hooks.js';
import type { CanvasWrite, SaveCanvas } from './canvas-save.js';

export type Target = { documentId?: string; artboardId?: string; revision?: number };
const defaultInteraction: CanvasInteraction = { selection: [], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' };

let tabView: string | undefined;
export function canvasView() {
  return tabView ??= crypto.randomUUID();
}

function useActivateView({ api, refresh }: Session, args: string, enabled: boolean) {
  const onScreen = useContext(PageActive);
  useEffect(() => {
    if (!onScreen || !enabled) return;
    let active = true;
    function focus() {
      if (!document.hasFocus() || document.visibilityState !== 'visible') return;
      // An empty write claims this view without sending potentially stale interaction values.
      void api.invoke('canvas.interaction.set', JSON.parse(args))
        .then(result => { if (active && result.ok) refresh(); }).catch(() => undefined);
    }
    focus();
    window.addEventListener('focus', focus);
    return () => { active = false; window.removeEventListener('focus', focus); };
  }, [api, refresh, args, enabled, onScreen]);
}

export function useInteraction(session: Session, target: Target) {
  const { api, stamp, invoke } = session;
  const args = JSON.stringify({ documentId: target.documentId, artboardId: target.artboardId, view: canvasView() });
  useActivateView(session, args, !!target.artboardId);
  const [receipt, store] = useState<{ key: string; view: CanvasInteraction; stamp: number }>();
  const viewed = useRead({ api, stamp, args, schema: canvasInteraction, id: 'canvas.interaction.get', enabled: !!target.artboardId });
  const interaction = receipt?.key === args && receipt.stamp >= stamp ? receipt.view : viewed ?? defaultInteraction;
  function readSelection(result: unknown) {
    const parsed = canvasInteraction.safeParse(result);
    if (!parsed.success) return false;
    store({ key: args, view: parsed.data, stamp: stamp + 1 });
    return true;
  }
  const setInteraction = (changes: Partial<CanvasInteraction>) =>
    invoke('canvas.interaction.set', { ...JSON.parse(args), ...changes }).then(readSelection);
  const marquee = (intent: Extract<CanvasIntent, { kind: 'marquee' }>) =>
    invoke('canvas.interaction.marquee', { ...JSON.parse(args), box: intent.box, additive: intent.additive }).then(readSelection);
  return { interaction, setInteraction, readSelection, marquee };
}

type EditInput = { session: Session; interaction: CanvasInteraction; layerId?: string; t(key: string): string;
  setInteraction(changes: Partial<CanvasInteraction>): Promise<boolean>; save: SaveCanvas;
  marquee: ReturnType<typeof useInteraction>['marquee'] };

export function canvasEdits(input: EditInput) {
  const { session: { invoke }, interaction, setInteraction } = input;
  async function commit(write: CanvasWrite) {
    const raw = await input.save(write);
    return canvasDocument.safeParse(raw).success;
  }
  return {
    mode: (mode: CanvasMode) => commit(({ documentId, revision }) => invoke('canvas.engine.set', { documentId, revision, mode })),
    engine: (engine: string) => commit(({ documentId, revision }) => invoke('canvas.engine.set', { documentId, revision, engine })),
    selectLayer: (id: string, toggle = false) => setInteraction({ selection: toggle ? toggleId(interaction.selection, id) : [id] }),
    camera: (viewport: CanvasViewport) => setInteraction({ viewport }),
    sketchTool: (sketchTool: CanvasInteraction['sketchTool']) => setInteraction({ sketchTool }),
    async gesture(intent: CanvasIntent) {
      switch (intent.kind) {
        case 'select': return setInteraction({ selection: [...intent.ids] });
        case 'marquee': return input.marquee(intent);
        case 'text': return commit(next => invoke('canvas.layer.text', { ...next, id: intent.id, text: intent.text }));
        case 'viewport': return setInteraction({ viewport: intent.viewport });
        case 'pen': return addPenPath(input, intent.path, commit);
        case 'ink': return commit(next => invoke('canvas.ink.edit', { ...next, strokes: intent.strokes, remove: intent.remove }));
        default: return commit(next => invoke('canvas.layers.pose', { ...next, poses: intent.poses }));
      }
    },
    ...svgInput(input),
    ...vectorEdits(input, commit),
  };
}

function addPenPath(input: EditInput, path: Extract<CanvasIntent, { kind: 'pen' }>['path'], commit: (write: CanvasWrite) => Promise<boolean>) {
  return commit(next => input.session.invoke('canvas.layer.add', { ...next,
    layer: { ...path, id: crypto.randomUUID(), parentId: null, rotation: 0, name: 'Pen path' } }));
}

function svgInput(input: EditInput) {
  const { session: { invoke, setNotice }, t } = input;
  async function importFile(file: FormDataEntryValue | null, message: string) {
    if (!(file instanceof File) || !/\.svg$/i.test(file.name) || file.size > 96_000) {
      setNotice(message);
      return;
    }
    const svg = await file.text().catch(() => undefined);
    if (svg === undefined) {
      setNotice(t('Studio could not read this SVG file. Choose the file again.'));
      return;
    }
    await input.save(next => invoke('canvas.svg.import', { ...next, name: file.name.slice(0, 160), svg }).then(result =>
      result && typeof result === 'object' && 'document' in result ? result.document : undefined));
  }
  return { importSvg: (data: FormData) => importFile(data.get('svg'), field(data, 'svgError')), dropSvg: importFile };
}

function toggleId(ids: readonly string[], id: string) {
  return ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id];
}

function vectorEdits(input: EditInput, commit: (write: CanvasWrite) => Promise<boolean>) {
  const { session: { invoke }, interaction: { selection } } = input;
  const vector = (next: Target) => ({ ...next, left: selection[0], right: selection[1], id: crypto.randomUUID() });
  return {
    union: () => commit(next => invoke('canvas.path.union', vector(next))),
    subtract: () => commit(next => invoke('canvas.path.subtract', vector(next))),
    intersect: () => commit(next => invoke('canvas.path.intersect', vector(next))),
  };
}
