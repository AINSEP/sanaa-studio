import { useContext, useEffect, useMemo, useState } from 'react';
import { canvasInteraction, canvasShortcutTools, document as canvasDocument, outcome, type CanvasInteraction, type CanvasMode, type CanvasViewport } from '@sanaa/contracts';
import type { CanvasIntent } from '@sanaa/canvas/engine';
import { PageActive } from '../shell/page-slots.js';
import { field } from '../shared/controls.js';
import type { Session } from '../shared/hooks.js';
import type { CanvasWrite, SaveCanvas } from './canvas-save.js';

export type Target = { documentId?: string; artboardId?: string; revision?: number };
const defaultInteraction: CanvasInteraction = { selection: [], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' };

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

function useInteractionState({ api, stamp, invoke }: Session, args: string, enabled: boolean) {
  const scope = useMemo(() => ({ active: true, started: 0, confirmed: 0, lastWrite: 0 }), [api, args]);
  const [shown, show] = useState<{ scope: typeof scope; interaction: CanvasInteraction }>();
  useEffect(() => {
    scope.active = true;
    return () => { scope.active = false; };
  }, [scope]);
  useEffect(() => {
    if (!enabled) return;
    let pending = true;
    const confirmed = scope.confirmed;
    void api.invoke('canvas.interaction.get', JSON.parse(args)).then(result => {
      if (!pending || !result.ok || confirmed !== scope.confirmed) return;
      const parsed = canvasInteraction.safeParse(result.value);
      if (parsed.success) show({ scope, interaction: parsed.data });
    }).catch(() => undefined);
    return () => { pending = false; };
  }, [api, args, enabled, scope, stamp]);

  async function write(tool: string, changes: object) {
    const started = ++scope.started;
    const parsed = canvasInteraction.safeParse(await invoke(tool, { ...JSON.parse(args), ...changes }));
    if (!parsed.success) return false;
    if (scope.active && started > scope.lastWrite) {
      scope.lastWrite = started;
      // Reads already in flight may have observed the old selection or camera.
      scope.confirmed++;
      show({ scope, interaction: parsed.data });
    }
    return true;
  }
  return { interaction: shown?.scope === scope ? shown.interaction : defaultInteraction, write };
}

export function useInteraction(session: Session, target: Target) {
  const args = JSON.stringify({ documentId: target.documentId, artboardId: target.artboardId, view: canvasView() });
  const enabled = !!target.artboardId;
  useActivateView(session, args, enabled);
  const { interaction, write } = useInteractionState(session, args, enabled);
  return {
    interaction,
    setInteraction: (changes: Partial<CanvasInteraction>) => write('canvas.interaction.set', changes),
    marquee: (intent: Extract<CanvasIntent, { kind: 'marquee' }>) =>
      write('canvas.interaction.marquee', { box: intent.box, additive: intent.additive }),
    selectAll: () => write(canvasShortcutTools.selectAll, {}),
    clearSelection: () => write(canvasShortcutTools.clear, { selection: [] }),
  };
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
