import { useState } from 'react';
import { canvasInteraction, document, type CanvasInteraction, type CanvasMode, type CanvasViewport } from '@sanaa/contracts';
import type { CanvasIntent } from '@sanaa/canvas/engine';
import { field } from '../shared/controls.js';
import { useRead, type Session } from '../shared/hooks.js';

export type Target = { documentId?: string; artboardId?: string; revision?: number };
export const defaultInteraction: CanvasInteraction = { selection: [], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' };

export function useInteraction(session: Session, target: Target) {
  const { api, stamp, invoke } = session;
  const args = JSON.stringify({ documentId: target.documentId, artboardId: target.artboardId });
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

type EditInput = { session: Session; target: Target; interaction: CanvasInteraction; layerId?: string;
  setInteraction(changes: Partial<CanvasInteraction>): Promise<boolean>; save(result: Promise<unknown>): Promise<unknown>;
  marquee: ReturnType<typeof useInteraction>['marquee'] };

export function canvasEdits(input: EditInput) {
  const { session: { invoke }, target, interaction, setInteraction } = input;
  async function commit(result: Promise<unknown>) {
    const raw = await input.save(result);
    return document.safeParse(raw).success;
  }
  return {
    mode: (mode: CanvasMode) => commit(invoke('canvas.engine.set', { documentId: target.documentId, revision: target.revision, mode })),
    engine: (engine: string) => commit(invoke('canvas.engine.set', { documentId: target.documentId, revision: target.revision, engine })),
    selectLayer: (id: string, toggle = false) => setInteraction({ selection: toggle ? toggleId(interaction.selection, id) : [id] }),
    camera: (viewport: CanvasViewport) => setInteraction({ viewport }),
    sketchTool: (sketchTool: CanvasInteraction['sketchTool']) => setInteraction({ sketchTool }),
    async gesture(intent: CanvasIntent) {
      switch (intent.kind) {
        case 'select': return setInteraction({ selection: [...intent.ids] });
        case 'marquee': return input.marquee(intent);
        case 'text': return commit(invoke('canvas.layer.text', { ...target, id: intent.id, text: intent.text }));
        case 'viewport': return setInteraction({ viewport: intent.viewport });
        case 'pen': return addPenPath(input, intent.path, commit);
        case 'ink': return commit(invoke('canvas.ink.edit', { ...target, strokes: intent.strokes, remove: intent.remove }));
        default: return commit(invoke('canvas.layers.pose', { ...target, poses: intent.poses }));
      }
    },
    ...svgInput(input),
    ...vectorEdits(input, commit),
  };
}

function addPenPath(input: EditInput, path: Extract<CanvasIntent, { kind: 'pen' }>['path'], commit: (request: Promise<unknown>) => Promise<boolean>) {
  return commit(input.session.invoke('canvas.layer.add', { ...input.target,
    layer: { ...path, id: crypto.randomUUID(), parentId: null, rotation: 0, name: 'Pen path' } }));
}

function svgInput(input: EditInput) {
  const { session: { invoke, setNotice }, target } = input;
  async function importFile(file: FormDataEntryValue | null, message: string) {
    if (!(file instanceof File) || !/\.svg$/i.test(file.name) || file.size > 96_000) {
      setNotice(message);
      return;
    }
    const svg = await file.text();
    await input.save(invoke('canvas.svg.import', { ...target, name: file.name.slice(0, 160), svg }).then(result =>
      result && typeof result === 'object' && 'document' in result ? result.document : undefined));
  }
  return { importSvg: (data: FormData) => importFile(data.get('svg'), field(data, 'svgError')), dropSvg: importFile };
}

function toggleId(ids: readonly string[], id: string) {
  return ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id];
}

function vectorEdits(input: EditInput, commit: (result: Promise<unknown>) => Promise<boolean>) {
  const { session: { invoke }, target, interaction: { selection } } = input;
  const vector = () => ({ ...target, left: selection[0], right: selection[1], id: crypto.randomUUID() });
  return {
    union: () => commit(invoke('canvas.path.union', vector())),
    subtract: () => commit(invoke('canvas.path.subtract', vector())),
    intersect: () => commit(invoke('canvas.path.intersect', vector())),
  };
}
