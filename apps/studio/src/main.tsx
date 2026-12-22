import '@fontsource-variable/inter-tight';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles.css';
import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SlotContribution } from '@sanaa/contracts';
import { createRoot } from 'react-dom/client';
import { I18nProvider, KitErrorBoundary, UiFailureProvider, useT } from '@jini-ai/ui';
import { startPageEvents } from './page-events/index.js';
import { UiKitProvider } from '@jini-ai/ui/react-kit';
import { uiKit } from '@jini-ai/ui-kit/react/ui-binding';
import { useAppearance } from './themes/use-appearance.js';
import { useLocalAccess } from './pages/LocalAccess.js';
import { AssistantSurface } from './shared/assistant-surface.js';
import { lazyView } from './shared/lazy-view.js';
import { useChatInventory } from './shared/chat-providers.js';
import { useWebMcp } from './shared/web-mcp.js';
import { useToolCatalog } from './shared/tool-catalog.js';
import { CommandPalette } from './command-palette/CommandPalette.js';
import { createApi, type StudioApi } from './shared/api.js';
import { Approvals, DiagnosticsPage, useStudioDiagnostics } from './shared/diagnostics.js';
import { ResourcesProvider } from './shared/resources-state.js';
import { useHostReads, useTools, type Session, ReadProvider } from './shared/hooks.js';
import { showPageSnapshot } from './shared/page-snapshot.js';
import { canvasEngines } from './canvas-engines.js';
import { LibraryPage } from './pages/LibraryPage.js';
import { ModulesPage } from './pages/ModulesPage.js';
import { AppShell } from './shell/AppShell.js';
import { useDisclosureEscape } from './shell/disclosure-escape.js';
import { useDockEscape, useDockWidth } from './shell/dock-state.js';
import { EditorFrames, useEditorPanel, type EditorPanel, editorRoutes, type EditorRoute } from './editor-frame/index.js';
import { useNavigation } from './shell/navigation.js';
import { usePageTitle } from './shell/page-title.js';
import { ModulePageView, SlotHost } from './shell/slots.js';
import { editorDocuments, moduleViews } from './module-views.js';
import { readDockPreference, saveDockPreference } from './shared/preferences.js';
import { dictionaries } from './i18n.js';

const AppearancePage = lazyView('AppearancePage', () => import('./pages/AppearancePage.js').then(page => ({ default: page.AppearancePage })));
const SettingsPage = lazyView('SettingsPage', () => import('./pages/SettingsPage.js').then(page => ({ default: page.SettingsPage })));
const CanvasPage = lazyView('CanvasPage', () => import('./pages/CanvasPage.js').then(page => ({ default: page.CanvasPage })));
const BrandPage = lazyView('BrandPage', () => import('./pages/BrandPage.js').then(page => ({ default: page.BrandPage })));
const FontsPage = lazyView('FontsPage', () => import('./pages/FontsPage.js').then(page => ({ default: page.FontsPage })));
const VideoPage = lazyView('VideoPage', () => import('./pages/VideoPage.js').then(page => ({ default: page.VideoPage })));

/** App-owned page views keyed by built-in route path. Module pages resolve by `viewKey` through the lazy literal map in module-views. */
type PageProps = { session: Session; slug?: string; openCanvas(slug: string): void; slots: readonly SlotContribution[]; editors: readonly EditorRoute[]; openRoute(path: string): void };
type PageView = (props: PageProps) => ReactNode;
const pageView: Partial<Record<string, PageView>> = { '/library': LibraryPage, '/canvas': CanvasRoute, '/video': VideoPage, '/brand': BrandPage, '/fonts': FontsPage };
function CanvasRoute({ slots, ...props }: PageProps) {
  return <CanvasPage {...props} engines={canvasEngines} inspectorSlots={context =>
    <SlotHost slot="canvas.inspector" contributions={slots} views={moduleViews.panels} context={context}/>}/>;
}
function useShell(session: Session) {
  const nav = useNavigation(session.api);
  const [open, setOpen] = useState(() => readDockPreference('open', 'false') === 'true');
  const toggleRef = useRef<HTMLButtonElement>(null);
  const expanded = nav.page === '/chat';
  const editor = useEditorPanel(nav.page === nav.workspace.route.path ? nav.workspace.route.editor : undefined);
  // An editor page shows the assistant over its own right-hand column instead of the dock.
  const dockOpen = open && !expanded && !editor.site;
  const setDock = useCallback((value: boolean) => {
    setOpen(value);
    saveDockPreference('open', String(value));
  }, []);
  const closeDock = useCallback(() => { setDock(false); toggleRef.current?.focus(); }, [setDock]);
  useDockEscape(dockOpen, closeDock);
  const expand = () => nav.open('/chat');
  const closeChat = () => closeAssistant({ expanded, editor, leave: () => nav.open(nav.workspacePath), closeDock });
  const toggleDock = () => { if (editor.site) editor.setTab(editor.assistant ? 'controls' : 'ai'); else setDock(!open); };
  const go = (next: string) => {
    nav.open(next);
    const target = nav.table.match(next)?.route;
    if (target?.kind === 'workspace' && target.path === next) void session.invoke('studio.navigate', { route: next }).then(nav.localNavigation);
  };
  const assistantShown = dockOpen || editor.assistant;
  return { nav, editor, dock: useDockWidth(), dockOpen, assistantShown, toggleDock, toggleRef, expand, expanded, closeChat, go };
}

function closeAssistant({ expanded, editor, leave, closeDock }: { expanded: boolean; editor: EditorPanel; leave(): void; closeDock(): void }) {
  if (expanded) leave();
  else if (editor.site) editor.setTab('controls');
  else closeDock();
}

function Studio({ api }: { api: StudioApi }) {
  const t = useT();
  const session = useTools(api);
  const shell = useShell(session);
  const access = useLocalAccess(session);
  const { nav, editor, expanded, assistantShown } = shell;
  useDisclosureEscape();
  usePageTitle({ table: nav.table, page: nav.page, t });
  const diagnostics = useStudioDiagnostics(session, nav.page ?? '');
  const inventory = useChatInventory(api, assistantShown || expanded || nav.page === '/settings');
  const appearance = useAppearance();
  const tools = useToolCatalog(api, nav.registryRevision);
  useWebMcp(api, tools, session.refresh);
  return <AppShell {...shell} session={session} localAccess={access?.localAccess} scheme={appearance.scheme} notice={session.notice && <div className="notice" data-succeeded={session.succeeded} role="status">{session.notice}</div>}
      palette={<CommandPalette table={nav.table} tools={tools} session={session} go={shell.go}/>}
      approvals={<Approvals model={diagnostics} session={session}/>}
      page={<main className="studio-main" hidden={expanded}>
        <Workspace session={session} nav={nav}/>
        <EditorFrames path={nav.page} table={nav.table} panel={editor} session={session} documents={editorDocuments}/>
        {(nav.page === '/memory' || nav.page === '/activity') && <DiagnosticsPage model={diagnostics} page={nav.page}/>}
        {nav.page === '/appearance' && <AppearancePage appearance={appearance}/>}
        <PreferencePages access={access} page={nav.page} session={session} changed={nav.refreshRegistry} inventory={inventory} go={shell.go}/>
      </main>}
      assistant={<KitErrorBoundary title={t('The assistant could not be shown.')} incident={{ step: 'Show the assistant dock', operation: 'ui.chat' }}>
        <AssistantSurface session={session} inventory={inventory} visible={assistantShown || expanded} expanded={expanded} column={editor.column}
          expand={shell.expand} close={shell.closeChat}/>
      </KitErrorBoundary>}/>;
}

function PreferencePages({ page, session, changed, inventory, go, access }: {
  access: ReturnType<typeof useLocalAccess>; page?: string; session: Session; changed(): void; inventory: ReturnType<typeof useChatInventory>; go(path: string): void;
}) {
  if (page === '/modules') return <ModulesPage session={session} changed={changed}/>;
  if (page === '/settings') return <SettingsPage access={access} inventory={inventory} session={session} openAppearance={() => go('/appearance')}/>;
  return null;
}

function Workspace({ session, nav }: { session: Session; nav: ReturnType<typeof useNavigation> }) {
  const t = useT();
  const { path: page, viewKey, editor } = nav.workspace.route;
  const Page = pageView[page];
  const ModuleView = viewKey === undefined ? undefined : moduleViews.pages[viewKey];
  const openCanvas = (slug: string) => nav.open('/canvas/' + slug);
  const { read, followJob } = useHostReads(session.api, session.refresh);
  const calls = useMemo(() => ({ invoke: session.invoke, read, followJob }), [session.invoke, read, followJob]);
  useEffect(() => showPageSnapshot(page === nav.page), [page, nav.page]);
  // Editor pages are drawn by the persistent frame layer.
  return <div hidden={page !== nav.page || editor !== undefined}><KitErrorBoundary key={page} title={t('This workspace page could not be shown.')}
    incident={{ step: 'Show workspace page', operation: 'ui.page' }}>
    {Page && <Page session={session} slug={nav.slug} openCanvas={openCanvas} slots={nav.slots} editors={editorRoutes(nav.table, editorDocuments)} openRoute={nav.open}/>}
    {!Page && ModuleView && <ModulePageView View={ModuleView} calls={calls}/>}
  </KitErrorBoundary></div>;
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
  const { reporter } = startPageEvents(window);
  createRoot(root).render(<UiFailureProvider reporter={reporter}><UiKitProvider kit={uiKit}><I18nProvider dictionaries={dictionaries} initialLocale="en">
    <ShellBoundary fallback={<ShellFallback/>}>
      <ReadProvider><ResourcesProvider api={api}><Studio api={api}/></ResourcesProvider></ReadProvider>
    </ShellBoundary>
  </I18nProvider></UiKitProvider></UiFailureProvider>);
}
