import { useContext, useEffect } from 'react';
import { canvasShortcutTools, document as canvasDocument, outcome, svgImportLimit, type CanvasInteraction, type CanvasMode, type CanvasViewport } from '@sanaa/contracts';
import type { CanvasIntent } from '@sanaa/canvas/engine';
import { PageActive } from '../shell/page-slots.js';
import { field } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import { useCanvasInteractionState, type InteractionChanges } from './canvas-interaction.js';
import type { CanvasWrite, SaveCanvas, SaveSelection } from './canvas-save.js';

export type Target = { documentId?: string; artboardId?: string; revision?: number };

let tabView: string | undefined;
export function canvasView() {
  return tabView ??= crypto.randomUUID();
}

async function claimView(api: Session['api'], args: string, signal: AbortSignal) {
  // The session's invoke is for edits. The focus claim also needs to cancel the HTTP request.
  const response = await api.request('/api/tools/call', {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal,
    body: JSON.stringify({ id: 'canvas.interaction.set', input: JSON.parse(args) }),
  });
  return outcome.safeParse(await response.json()).data?.ok ?? false;
}

function useActivateView({ api, refresh }: Session, args: string, enabled: boolean) {
  const onScreen = useContext(PageActive);
  useEffect(() => {
    if (!onScreen || !enabled || typeof document === 'undefined') return;
    let controller: AbortController | undefined;
    const focused = () => document.hasFocus() && document.visibilityState === 'visible';
    function blur() {
      controller?.abort();
      controller = undefined;
    }
    async function claim({ signal }: AbortController) {
      const attempt = () => claimView(api, args, signal).catch(() => false);
      let ok = await attempt();
      if (!ok && !signal.aborted && focused()) ok = await attempt();
      if (ok && !signal.aborted) refresh();
    }
    function focus() {
      if (controller || !focused()) return;
      // An empty write claims this view without sending potentially stale interaction values.
      controller = new AbortController();
      void claim(controller);
    }
    const visibility = () => { if (focused()) focus(); else blur(); };
    focus();
    window.addEventListener('focus', focus);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      blur();
      window.removeEventListener('focus', focus);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [api, refresh, args, enabled, onScreen]);
}

export function useInteraction(session: Session, target: Target) {
  const args = JSON.stringify({ documentId: target.documentId, artboardId: target.artboardId, view: canvasView() });
  const enabled = !!target.artboardId;
  useActivateView(session, args, enabled);
  const { interaction, setInteraction, write, readSelection, selectionAvailable } = useCanvasInteractionState(session, args, enabled);
  return {
    interaction,
    setInteraction,
    readSelection,
    selectionAvailable,
    marquee: (intent: Extract<CanvasIntent, { kind: 'marquee' }>) =>
      write('canvas.interaction.marquee', { box: intent.box, additive: intent.additive }),
    selectAll: () => write(canvasShortcutTools.selectAll, {}),
    clearSelection: () => write(canvasShortcutTools.clear, { selection: [] }),
  };
}

type EditInput = { session: Session; t(key: string): string;
  setInteraction(changes: InteractionChanges): Promise<boolean>; save: SaveCanvas; saveSelection: SaveSelection;
  marquee: ReturnType<typeof useInteraction>['marquee'] };

export function canvasEdits(input: EditInput) {
  const { session: { invoke }, setInteraction } = input;
  function pick(id: string, toggle: boolean, keep = false) {
    return setInteraction(current => ({ selection: toggle ? toggleId(current.selection, id)
      : keep && current.selection.includes(id) ? current.selection : [id] }));
  }
  async function commit(write: CanvasWrite) {
    const raw = await input.save(write);
    return canvasDocument.safeParse(raw).success;
  }
  return {
    mode: (mode: CanvasMode) => commit(({ documentId, revision }) => invoke('canvas.engine.set', { documentId, revision, mode })),
    engine: (engine: string) => commit(({ documentId, revision }) => invoke('canvas.engine.set', { documentId, revision, engine })),
    selectLayer: (id: string, toggle = false) => pick(id, toggle),
    camera: (viewport: CanvasViewport) => setInteraction({ viewport }),
    sketchTool: (sketchTool: CanvasInteraction['sketchTool']) => setInteraction({ sketchTool }),
    async gesture(intent: CanvasIntent) {
      switch (intent.kind) {
        case 'select': return setInteraction({ selection: [...intent.ids] });
        case 'pick': return pick(intent.id, intent.toggle, true);
        case 'marquee': return input.marquee(intent);
        case 'text': return commit(next => invoke('canvas.layer.text', { ...next, id: intent.id, text: intent.text }));
        case 'viewport': return setInteraction({ viewport: intent.viewport });
        case 'pen': return addPenPath(input, intent.path, commit);
        case 'ink': return commit(next => invoke('canvas.ink.edit', { ...next, strokes: intent.strokes, remove: intent.remove }));
        default: return commit(next => invoke('canvas.layers.pose', { ...next, poses: intent.poses }));
      }
    },
    ...svgInput(input),
    ...vectorEdits(input),
  };
}

function addPenPath(input: EditInput, path: Extract<CanvasIntent, { kind: 'pen' }>['path'], commit: (write: CanvasWrite) => Promise<boolean>) {
  return commit(next => input.session.invoke('canvas.layer.add', { ...next,
    layer: { ...path, id: crypto.randomUUID(), parentId: null, rotation: 0, name: 'Pen path' } }));
}

function svgInput(input: EditInput) {
  const { session: { invoke, setNotice }, t } = input;
  async function importFile(file: FormDataEntryValue | null, message: string) {
    if (!(file instanceof File) || !/\.svg$/i.test(file.name) || file.size > svgImportLimit) {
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

function vectorEdits({ session: { invoke }, saveSelection }: EditInput) {
  function combine(tool: string) {
    return saveSelection((next, [left, right]) => invoke(tool, { ...next, left, right, id: crypto.randomUUID() }), 2);
  }
  return {
    union: () => combine('canvas.path.union'),
    subtract: () => combine('canvas.path.subtract'),
    intersect: () => combine('canvas.path.intersect'),
  };
}
