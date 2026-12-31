import { Suspense, useMemo, type ComponentType } from 'react';
import { KitErrorBoundary, useT } from '@jini-ai/ui';
import { libraryPage, type CanvasInspectorContext, type CanvasInspectorPanelProps, type ModulePageProps, type ModuleViewHost, type SlotContribution, type SlotId } from '@sanaa/contracts';
import { readLibraryPages } from '../shared/library-reads.js';
import { useMountedFollow, useMountedInvoke } from '../shared/hooks.js';

export type PanelViews = Readonly<Record<string, ComponentType<CanvasInspectorPanelProps>>>;
export type PageViews = Readonly<Record<string, ComponentType<ModulePageProps>>>;
type Invoke = ModuleViewHost['invoke'];
type Calls = Pick<ModuleViewHost, 'invoke' | 'read' | 'followJob'>;

/** One slot's contributions in contribution order, then by ID. A contribution without an app-owned view renders nothing. */
export function slotEntries(slot: SlotId, contributions: readonly SlotContribution[], views: PanelViews) {
  return contributions.filter(entry => entry.slotId === slot && Object.hasOwn(views, entry.viewKey))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
}

/**
 * Module panels for one slot. Each sits in its own inspector section with its own Suspense and error boundary, so a
 * panel that fails or loads slowly never affects the canvas or another panel. Removing the module unmounts the panel;
 * a lazy load that finishes afterwards has nothing to render into.
 */
export function SlotHost({ slot, contributions, views, context }: {
  slot: SlotId; contributions: readonly SlotContribution[]; views: PanelViews; context: CanvasInspectorContext;
}) {
  return <>{slotEntries(slot, contributions, views).map(entry =>
    <SlotPanel key={entry.id} entry={entry} View={views[entry.viewKey]!} context={context}/>)}</>;
}

function SlotPanel({ entry, View, context }: { entry: SlotContribution; View: ComponentType<CanvasInspectorPanelProps>; context: CanvasInspectorContext }) {
  const t = useT();
  const calls = useGuardedCalls(context);
  const scoped = useMemo(() => ({ ...context, ...calls }), [context, calls]);
  return <details className="inspector-section" data-slot-panel={entry.id} open>
    <summary>{t(entry.label ?? entry.id)}</summary>
    <KitErrorBoundary title={t('This panel could not be shown.')} incident={{ step: 'Show a module inspector panel', operation: 'ui.slot' }}>
      <Suspense fallback={<p className="inspector-hint">{t('Loading panel')}</p>}><View context={scoped}/></Suspense>
    </KitErrorBoundary>
  </details>;
}

/** A module page inside its own Suspense boundary; the workspace error boundary around it contains failures. */
export function ModulePageView({ View, calls }: { View: ComponentType<ModulePageProps>; calls: Calls }) {
  const t = useT();
  const guarded = useGuardedCalls(calls);
  const host = useMemo<ModulePageProps['host']>(() => ({
    t, ...guarded,
    readLibrary: kind => readLibraryPages(async after =>
      libraryPage.parse(await guarded.read('library.list', { kind, limit: 100, after })))
      .then(page => page.items, () => undefined),
  }), [t, guarded]);
  return <Suspense fallback={<p className="inspector-hint">{t('Loading page')}</p>}><View host={host}/></Suspense>;
}

/** A view's tool calls and job subscriptions, all dropped or stopped once the view unmounts. */
function useGuardedCalls(calls: Calls): Calls {
  const invoke = useMountedInvoke(calls.invoke as Invoke);
  const legacy = useMountedInvoke(calls.read);
  const outcome = useMountedInvoke(calls.read.outcome ?? noOutcome);
  const read = useMemo(() => calls.read.outcome ? Object.assign(legacy, { outcome }) : legacy, [legacy, outcome, calls.read]);
  const followJob = useMountedFollow(calls.followJob);
  return useMemo(() => ({ invoke, read, followJob }), [invoke, read, followJob]);
}

const noOutcome = async () => undefined;
