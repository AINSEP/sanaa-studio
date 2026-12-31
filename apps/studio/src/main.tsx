import '@fontsource-variable/inter-tight';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import './shell/shell.css';
import { Component, Profiler, useCallback, useEffect, useEffectEvent, useMemo, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import type { SlotContribution } from '@sanaa/contracts';
import { createRoot } from 'react-dom/client';
import { I18nProvider, KitErrorBoundary, REMIXICON_STYLESHEET_MARKER, UiFailureProvider, useT } from '@jini-ai/ui';
import { untilUsable } from './page-events/readiness.js';
import { startPageEvents } from './page-events/index.js';
import { UiKitProvider } from '@jini-ai/ui/react-kit';
import { uiKit } from '@jini-ai/ui-kit/react/ui-binding';
import { useAppearance } from './themes/use-appearance.js';
import { useLocalAccess } from './pages/LocalAccess.js';
import { AssistantSurface } from './shared/assistant-surface.js';
import { startStudioTab } from './shared/studio-tab.js';
import { lazyView, lazyWorkspace } from './shared/lazy-view.js';
import { useChatInventory } from './shared/chat-providers.js';
import { useWebMcp } from './shared/web-mcp.js';
import { useToolCatalog } from './shared/tool-catalog.js';
import { CommandPalette } from './command-palette/CommandPalette.js';
import { createApi, type StudioApi } from './shared/api.js';
import { Approvals, useStudioDiagnostics } from './shared/diagnostics.js';
import { ResourcesProvider, useResources } from './shared/resources-state.js';
import { useHostReads, useTools, type Session, ReadProvider } from './shared/hooks.js';
import { showPageSnapshot } from './shared/page-snapshot.js';
import { canvasEngines } from './canvas-engines.js';
import { LibraryPage } from './pages/LibraryPage.js';
import { FFmpegRow } from './modules/FFmpegRow.js';
import { ModulesPage, type ModuleLinks } from './pages/ModulesPage.js';
import { AppShell } from './shell/AppShell.js';
import { WorkspaceBoundary } from './shell/workspace-boundary.js';
import { useDisclosureEscape } from './shell/disclosure-escape.js';
import { useDockEscape } from './shell/dock-state.js';
import { EditorFrames, useEditorPanel, editorRoutes, type EditorRoute } from './editor-frame/index.js';
import { startDesktopLeave } from './editor-frame/desktop-leave.js';
import { agentRoute, useNavigation } from './shell/navigation.js';
import { parseAddress } from './shell/address.js';
import { focusWhenReady, useAssistantReveal, useNarrow } from './shell/column-state.js';
import { PageActive, PageSlotsProvider, useControlsPresence, useNoControls, useRightColumn } from './shell/page-slots.js';
import { resourceWarning } from './shared/resource-values.js';
import { ModulePageView, SlotHost } from './shell/slots.js';
import { editorDocuments, moduleViews } from './module-views.js';
import { dictionaries } from './i18n.js';

const SettingsPage = lazyView('SettingsPage', () => import('./pages/SettingsPage.js').then(page => ({ default: page.SettingsPage })));
const ObservabilityScreen = lazyView('ObservabilityScreen', () => import('./sections/observability/index.js').then(page => ({ default: page.ObservabilityScreen })));
const CanvasPage = lazyWorkspace('CanvasPage', async () => {
  const [{ CanvasPage }, { useCanvas }] = await Promise.all([import('./pages/CanvasPage.js'), import('./pages/canvas-model.js')]);
  function useCanvasWithControls(...args: Parameters<typeof useCanvas>) {
    const model = useCanvas(...args);
    // The document list is the first read and decides whether the page can draw an artboard.
    const [documents] = model.failures;
    useNoControls(!documents?.loading && !model.board);
    return model;
  }
  return { default: (props: ComponentProps<typeof CanvasPage>) => <CanvasPage {...props} useCanvasHook={useCanvasWithControls}/> };
});
const BrandPage = lazyView('BrandPage', () => import('./pages/BrandPage.js').then(page => ({ default: page.BrandPage })));
const FontsPage = lazyView('FontsPage', () => import('./pages/FontsPage.js').then(page => ({ default: page.FontsPage })));
const VideoPage = lazyWorkspace('VideoPage', () => import('./pages/VideoPage.js').then(page => ({ default: page.VideoPage })));
const sectionViews: Partial<Record<string, ComponentType<{ session: Session }>>> = {
  '/plugins': lazyView('PluginsPage', () => import('./sections/plugins/index.js').then(page => ({ default: page.PluginsPage }))),
  '/agent-plugins': lazyView('AgentPluginsPage', () => import('./sections/agent-plugins/index.js').then(page => ({ default: page.AgentPluginsPage }))),
  '/skills': lazyView('SkillsPage', () => import('./sections/skills/index.js').then(page => ({ default: page.SkillsPage }))),
  '/connectors': lazyView('ConnectorsPage', () => import('./sections/connectors/index.js').then(page => ({ default: page.ConnectorsPage }))),
  '/secrets': lazyView('SecretsPage', () => import('./sections/secrets/index.js').then(page => ({ default: page.SecretsPage }))),
};

/** App-owned page views keyed by built-in route path. Module pages resolve by `viewKey` through the lazy literal map in module-views. */
type PageProps = { session: Session; slug?: string; openCanvas(slug: string): void; slots: readonly SlotContribution[]; editors: readonly EditorRoute[]; openRoute(path: string): void };
type PageView = (props: PageProps) => ReactNode;
const pageView: Partial<Record<string, PageView>> = { '/library': LibraryPage, '/canvas': CanvasRoute, '/video': VideoPage, '/brand': BrandPage };
/** Tabs that are still pages of their own, keyed by address. */
const tabView: Partial<Record<string, PageView>> = { '/brand?tab=fonts': FontsPage };
function CanvasRoute({ slots, ...props }: PageProps) {
  return <CanvasPage {...props} engines={canvasEngines} inspectorSlots={context =>
    <SlotHost slot="canvas.inspector" contributions={slots} views={moduleViews.panels} context={context}/>}/>;
}

function useShell(session: Session) {
  const nav = useNavigation(session.api);
  const editor = useEditorPanel(nav.page === nav.workspace.route.path ? nav.workspace.route.editor : undefined);
  const column = useRightColumn(!!editor.site);
  const narrow = useNarrow();
  // Every editor page has a Controls side: it puts the chat away and gives the editor its own column back.
  useControlsPresence(!!editor.site, true);
  const { shown: chatShown, opened: chatOpened } = useAssistantReveal(column, { page: nav.page, editor: !!editor.site, narrow });
  const { close, fold, show } = column;
  const closeColumn = useCallback(() => {
    close(chatShown);
    document.querySelector<HTMLElement>('[data-agent-element="column-ai"]')?.focus();
  }, [close, chatShown]);
  // A window that turns narrow starts with the page in view, whichever side was last pressed.
  useEffect(() => { if (narrow) fold(); }, [narrow, fold]);
  useDockEscape(narrow && column.open, closeColumn);
  // Show the chat for this request only, even if switching editors replaces the column action.
  const revealChat = useEffectEvent(() => show('ai'));
  useEffect(() => {
    if (!nav.chatRequests) return;
    revealChat();
    return focusWhenReady('.studio-assistant textarea:not(:disabled)');
  }, [nav.chatRequests]);
  const go = (next: string) => {
    nav.open(next);
    const route = agentRoute(nav.table, next);
    if (route) void session.invoke('studio.navigate', { route }).then(nav.localNavigation);
  };
  return { nav, editor, column, narrow, closeColumn, go, chatShown, chatOpened };
}

function Studio({ api, events }: { api: StudioApi; events: ReturnType<typeof startPageEvents> }) {
  const t = useT();
  const session = useTools(api);
  const shell = useShell(session);
  const { nav, editor, column, narrow, chatShown, chatOpened } = shell;
  usePageEvents(events, nav);
  const access = useLocalAccess(session);
  useDisclosureEscape();
  const diagnostics = useStudioDiagnostics(session);
  const { memory } = useResources();
  const marks = [
    resourceWarning(memory) && t('High memory or CPU use'),
    access?.localAccess === 'locked' && !access.canManage && t('This window cannot manage a locked Studio'),
  ].filter(mark => typeof mark === 'string');
  const inventory = useChatInventory(api, chatShown || nav.page === '/settings');
  const appearance = useAppearance();
  const tools = useToolCatalog(api, nav.registryRevision);
  useWebMcp(api, tools, session.refresh);
  return <AppShell nav={nav} go={shell.go} editor={editor} narrow={narrow} chatShown={chatShown} session={session} scheme={appearance.scheme} bell={diagnostics} marks={marks}
      setScheme={scheme => appearance.change({ scheme })}
      palette={<CommandPalette table={nav.table} tools={tools} session={session} go={shell.go}/>}
      approvals={<Approvals model={diagnostics} session={session}/>}
      page={<Profiler id={pagePattern(nav) ?? '/'} onRender={events.render}><main className="studio-main">
        <Workspace session={session} nav={nav}/>
        <EditorFrames path={nav.page} table={nav.table} panel={editor} session={session} documents={editorDocuments}
          chat={!narrow && column.side === 'ai'} side={column.side}/>
        <ShellPages page={nav.page} tab={nav.tab} session={session} changed={nav.refreshRegistry} links={{ table: nav.table, go: shell.go }}
          access={access} inventory={inventory} diagnostics={diagnostics} appearance={appearance}/>
      </main></Profiler>}
      assistant={chatOpened && <KitErrorBoundary title={t('The assistant could not be shown.')} incident={{ step: 'Show the assistant dock', operation: 'ui.chat' }}>
        <AssistantSurface session={session} inventory={inventory} visible={chatShown} close={shell.closeColumn}/>
      </KitErrorBoundary>}/>;
}

function usePageEvents(events: ReturnType<typeof startPageEvents>, nav: ReturnType<typeof useNavigation>) {
  const page = pagePattern(nav);
  useEffect(() => () => events.dispose(), [events]);
  const { navigatedAt } = nav;
  useEffect(() => {
    if (page) return untilUsable(events.view(page, navigatedAt));
  }, [events, page, navigatedAt]);
}

function pagePattern({ page, workspace }: ReturnType<typeof useNavigation>) {
  // page is the static catalog descriptor path. Never include the address or parameter values.
  if (page !== workspace.route.path) return page;
  return page + Object.keys(workspace.params).map(name => '/:' + name).join('');
}

type ShellPageProps = {
  page?: string; tab?: string; session: Session; changed(): void; links: ModuleLinks; access: ReturnType<typeof useLocalAccess>; inventory: ReturnType<typeof useChatInventory>;
  diagnostics: ReturnType<typeof useStudioDiagnostics>; appearance: ReturnType<typeof useAppearance>;
};

function ShellPages({ page, changed, links, ...props }: ShellPageProps) {
  if (page === '/modules') return <ModulesPage session={props.session} changed={changed} links={links} tools={<FFmpegRow session={props.session}/>}/>;
  if (page === '/settings') return <SettingsPage {...props}/>;
  if (page === '/observability') return <ObservabilityScreen api={props.session.api} tab={props.tab}/>;
  const Section = page === undefined ? undefined : sectionViews[page];
  return Section ? <Section session={props.session}/> : null;
}

function Workspace({ session, nav }: { session: Session; nav: ReturnType<typeof useNavigation> }) {
  const { path: page, viewKey, editor } = nav.workspace.route;
  const tab = parseAddress(nav.workspaceAddress).searchParams.get('tab');
  const view = page + '?tab=' + tab;
  const Page = tabView[view] ?? pageView[page];
  const ModuleView = viewKey === undefined ? undefined : moduleViews.pages[viewKey];
  const openCanvas = (slug: string) => nav.open('/canvas/' + slug);
  const { read, followJob } = useHostReads(session.api, session.refresh);
  const calls = useMemo(() => ({ invoke: session.invoke, read, followJob }), [session.invoke, read, followJob]);
  const onScreen = page === nav.page && editor === undefined;
  useEffect(() => showPageSnapshot(page === nav.page), [page, nav.page]);
  // Editor pages are drawn by the persistent frame layer.
  return <div hidden={!onScreen}><PageActive value={onScreen}>
    <WorkspaceBoundary key={tabView[view] ? view : page}>
      {Page && <Page session={session} slug={nav.slug} openCanvas={openCanvas} slots={nav.slots} editors={editorRoutes(nav.table, editorDocuments)} openRoute={nav.open}/>}
      {!Page && ModuleView && <ModulePageView View={ModuleView} calls={calls}/>}
    </WorkspaceBoundary>
  </PageActive></div>;
}

class ShellBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
function ShellFallback() {
  const t = useT();
  return <p role="alert">{t('Studio could not open. Reload the window to try again.')}</p>;
}

const root = document.getElementById('root');
if (root) startStudio(root, createApi(fetch));

function startStudio(root: HTMLElement, api: StudioApi) {
  // Vite injects the entry CSS as a style in development. Claim it just like the built link
  // before Jini tries to load its fallback relative to the optimized dependency bundle.
  if (import.meta.env.DEV) {
    document.querySelector('style[data-vite-dev-id$="/src/styles.css"]')?.setAttribute(REMIXICON_STYLESHEET_MARKER, '');
  }
  startStudioTab();
  startDesktopLeave(window);
  const events = startPageEvents(window);
  createRoot(root).render(<Profiler id="studio" onRender={events.render}><UiFailureProvider reporter={events.reporter}><UiKitProvider kit={uiKit}><I18nProvider dictionaries={dictionaries} initialLocale="en">
    <ShellBoundary fallback={<ShellFallback/>}>
      <ReadProvider><ResourcesProvider api={api}><PageSlotsProvider><Studio api={api} events={events}/></PageSlotsProvider></ResourcesProvider></ReadProvider>
    </ShellBoundary>
  </I18nProvider></UiKitProvider></UiFailureProvider></Profiler>);
}
