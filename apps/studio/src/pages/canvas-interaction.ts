import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSerialWrites, type SerialWrites } from '@jini-ai/ui/panel-kit';
import { canvasInteraction, type CanvasInteraction, type CanvasViewport } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';

const initial: CanvasInteraction = { selection: [], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' };
type Camera = { viewport: CanvasViewport };
type Scope = {
  listeners: Set<() => void>;
  writes: SerialWrites;
  selections: number;
  selectionFailed: boolean;
  pending: number;
  version: number;
  reads: number;
  shownRead: number;
  confirmed: CanvasInteraction;
  camera?: Camera;
  waiting?: { camera: Camera; sent: Promise<boolean> };
};
export type InteractionChanges = Partial<CanvasInteraction> | ((confirmed: CanvasInteraction) => Partial<CanvasInteraction>);

const apiScopes = new WeakMap<Session['api'], Map<string, Scope>>();

function scopesFor(api: Session['api']) {
  const scopes = apiScopes.get(api) ?? new Map<string, Scope>();
  apiScopes.set(api, scopes);
  return scopes;
}

function shownInteraction(scope: Scope) {
  return scope.camera ? { ...scope.confirmed, viewport: scope.camera.viewport } : scope.confirmed;
}

function publish(scope: Scope) {
  for (const listener of scope.listeners) listener();
}

export function useCanvasInteractionState(session: Session, args: string, enabled: boolean) {
  const { api, stamp } = session;
  const writes = useSerialWrites();
  const scopes = useMemo(() => scopesFor(api), [api]);
  const scope = useMemo<Scope>(() => scopes.get(args) ?? {
    listeners: new Set(), writes, pending: 0, selections: 0, selectionFailed: false,
    version: 0, reads: 0, shownRead: 0, confirmed: initial,
  }, [scopes, args, writes]);
  const [shown, show] = useState<{ scope: Scope; interaction: CanvasInteraction }>();
  const release = useCallback(() => {
    if (!scope.listeners.size && !scope.pending && scopes.get(args) === scope) scopes.delete(args);
  }, [scope, scopes, args]);

  useEffect(() => {
    const update = () => show({ scope, interaction: shownInteraction(scope) });
    scope.listeners.add(update);
    scopes.set(args, scope);
    update();
    return () => { scope.listeners.delete(update); release(); };
  }, [scope, scopes, args, release]);

  const query = useMemo(() => ({ api, args, stamp }), [api, args, stamp]);
  useEffect(() => {
    if (!enabled || scope.pending) return;
    // A slow answer still counts unless a later read was shown first, or a write intervened.
    const read = ++scope.reads;
    const { version } = scope;
    void query.api.invoke('canvas.interaction.get', JSON.parse(query.args)).then(result => {
      if (read < scope.shownRead || !result.ok || version !== scope.version) return;
      const parsed = canvasInteraction.safeParse(result.value);
      if (parsed.success) {
        scope.shownRead = read;
        scope.confirmed = parsed.data;
        scope.selectionFailed = false;
        publish(scope);
      }
    }).catch(() => undefined);
  }, [query, enabled, scope]);

  const actions = interactionWrites({ scope, args, invoke: session.invoke, release });
  return { interaction: shown?.scope === scope ? shown.interaction : shownInteraction(scope), ...actions };
}

function interactionWrites({ scope, args, invoke, release }: {
  scope: Scope; args: string; invoke: Session['invoke']; release(): void;
}) {
  function queue(task: () => Promise<boolean>, selection = false) {
    scope.version++;
    scope.pending++;
    if (selection) scope.selections++;
    return scope.writes.run({ task: async () => {
      let ok = false;
      try { return ok = await task(); }
      finally {
        if (selection) { scope.selections--; scope.selectionFailed = !ok; }
        scope.pending--;
        release();
      }
    } }, { key: args });
  }
  async function send(tool: string, changes: object) {
    const parsed = canvasInteraction.safeParse(await invoke(tool, { ...JSON.parse(args), ...changes }));
    if (!parsed.success) return false;
    scope.confirmed = parsed.data;
    publish(scope);
    return true;
  }
  function setInteraction(changes: InteractionChanges) {
    const tool = 'canvas.interaction.set';
    if (typeof changes === 'function') return queue(() => send(tool, changes(scope.confirmed)), true);
    if (changes.viewport && Object.keys(changes).length === 1) {
      return setCamera(changes.viewport, { scope, queue, publish: () => publish(scope), send: viewport => send(tool, { viewport }) });
    }
    return queue(() => send(tool, changes), changes.selection !== undefined);
  }
  return {
    setInteraction,
    write: (tool: string, changes: object) => queue(() => send(tool, changes), true),
    selectionAvailable: () => scope.selections > 0 || scope.confirmed.selection.length > 0,
    // Read after earlier selection writes, before later clicks can change this command's target.
    readSelection: () => scope.writes.run({
      task: async () => scope.selectionFailed ? undefined : scope.confirmed.selection,
    }, { key: args }),
  };
}

function setCamera(viewport: CanvasViewport, { scope, queue, publish, send }: {
  scope: Scope; queue(task: () => Promise<boolean>): Promise<boolean>; publish(): void; send(viewport: CanvasViewport): Promise<boolean>;
}) {
  if (scope.waiting) {
    scope.waiting.camera.viewport = viewport;
    publish();
    return scope.waiting.sent;
  }
  const camera = { viewport };
  const sent = queue(async () => {
    scope.waiting = undefined;
    try { return await send(camera.viewport); }
    finally {
      // An older reply can update the selection while the newest camera stays on screen.
      if (scope.camera === camera) { scope.camera = undefined; publish(); }
    }
  });
  scope.waiting = { camera, sent };
  scope.camera = camera;
  publish();
  return sent;
}
