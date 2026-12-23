import { useEffect, useMemo, useState } from 'react';
import { useSerialWrites } from '@jini-ai/ui/panel-kit';
import { canvasInteraction, type CanvasInteraction, type CanvasViewport } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';

const initial: CanvasInteraction = { selection: [], viewport: { x: 0, y: 0, zoom: 1 }, sketchTool: 'draw' };
type Camera = { viewport: CanvasViewport };
type Scope = {
  active: boolean;
  pending: number;
  version: number;
  reads: number;
  shownRead: number;
  confirmed: CanvasInteraction;
  camera?: Camera;
  waiting?: { camera: Camera; sent: Promise<boolean> };
};
export type InteractionChanges = Partial<CanvasInteraction> | ((confirmed: CanvasInteraction) => Partial<CanvasInteraction>);

export function useCanvasInteractionState(session: Session, args: string, enabled: boolean) {
  const { api, stamp } = session;
  const writes = useSerialWrites();
  const scopes = useMemo(() => new Map<string, Scope>(), [api]);
  const scope = useMemo<Scope>(() => scopes.get(args) ?? { active: true, pending: 0, version: 0, reads: 0, shownRead: 0, confirmed: initial }, [scopes, args]);
  const [shown, show] = useState<{ scope: Scope; interaction: CanvasInteraction }>();
  const release = () => { if (!scope.active && !scope.pending) scopes.delete(args); };
  const publish = () => {
    const interaction = scope.camera ? { ...scope.confirmed, viewport: scope.camera.viewport } : scope.confirmed;
    if (scope.active) show({ scope, interaction });
  };

  useEffect(() => {
    scope.active = true;
    scopes.set(args, scope);
    return () => { scope.active = false; release(); };
  }, [scope, scopes, args]);

  useEffect(() => {
    if (!enabled) return;
    // The poll starts a new read every few seconds. A slow answer still counts unless a later read was shown first.
    const read = ++scope.reads;
    const { version, pending } = scope;
    void api.invoke('canvas.interaction.get', JSON.parse(args)).then(result => {
      if (read < scope.shownRead || !result.ok || pending || version !== scope.version) return;
      const parsed = canvasInteraction.safeParse(result.value);
      if (parsed.success) { scope.shownRead = read; scope.confirmed = parsed.data; publish(); }
    }).catch(() => undefined);
  }, [api, args, enabled, scope, stamp]);

  const actions = interactionWrites({ scope, args, invoke: session.invoke, writes, publish, release });
  return { interaction: shown?.scope === scope ? shown.interaction : scope.confirmed, ...actions };
}

function interactionWrites({ scope, args, invoke, writes, publish, release }: {
  scope: Scope; args: string; invoke: Session['invoke']; writes: ReturnType<typeof useSerialWrites>;
  publish(): void; release(): void;
}) {
  function queue(task: () => Promise<boolean>) {
    scope.version++;
    scope.pending++;
    return writes.run({ task: async () => {
      try { return await task(); }
      finally { scope.pending--; release(); }
    } }, { key: args });
  }
  async function send(tool: string, changes: object) {
    const parsed = canvasInteraction.safeParse(await invoke(tool, { ...JSON.parse(args), ...changes }));
    if (!parsed.success) return false;
    scope.confirmed = parsed.data;
    publish();
    return true;
  }
  function setInteraction(changes: InteractionChanges) {
    const tool = 'canvas.interaction.set';
    if (typeof changes === 'function') return queue(() => send(tool, changes(scope.confirmed)));
    if (changes.viewport && Object.keys(changes).length === 1) {
      return setCamera(changes.viewport, { scope, queue, publish, send: viewport => send(tool, { viewport }) });
    }
    return queue(() => send(tool, changes));
  }
  return { setInteraction, write: (tool: string, changes: object) => queue(() => send(tool, changes)) };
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
