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
import { I18nProvider, KitErrorBoundary, useT } from '@jini-ai/ui';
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
import { useHostReads, useTools, type Session } from './shared/hooks.js';
import { showPageSnapshot } from './shared/page-snapshot.js';
import { canvasEngines } from './canvas-engines.js';
import { LibraryPage } from './pages/LibraryPage.js';
import { ModulesPage } from './pages/ModulesPage.js';
import { AppShell } from './shell/AppShell.js';
import { useDockEscape, useDockWidth } from './shell/dock-state.js';
import { useNavigation } from './shell/navigation.js';
import { ModulePageView, SlotHost } from './shell/slots.js';
import { moduleViews } from './module-views.js';
import { readDockPreference, saveDockPreference } from './shared/preferences.js';
import { dictionaries } from './i18n.js';

const AppearancePage = lazyView('AppearancePage', () => import('./pages/AppearancePage.js').then(page => ({ default: page.AppearancePage })));
const SettingsPage = lazyView('SettingsPage', () => import('./pages/SettingsPage.js').then(page => ({ default: page.SettingsPage })));
const CanvasPage = lazyView('CanvasPage', () => import('./pages/CanvasPage.js').then(page => ({ default: page.CanvasPage })));
const BrandPage = lazyView('BrandPage', () => import('./pages/BrandPage.js').then(page => ({ default: page.BrandPage })));
const FontsPage = lazyView('FontsPage', () => import('./pages/FontsPage.js').then(page => ({ default: page.FontsPage })));
const VideoPage = lazyView('VideoPage', () => import('./pages/VideoPage.js').then(page => ({ default: page.VideoPage })));

/** App-owned page views keyed by built-in route path. Module pages resolve by `viewKey` through the lazy literal map in module-views. */
type PageProps = { session: Session; slug?: string; openCanvas(slug: string): void; slots: readonly SlotContribution[] };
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
  const dockOpen = open && !expanded;
  const setDock = useCallback((value: boolean) => {
    setOpen(value);
    saveDockPreference('open', String(value));
  }, []);
  const closeDock = useCallback(() => { setDock(false); toggleRef.current?.focus(); }, [setDock]);
  useDockEscape(dockOpen, closeDock);
  const expand = () => nav.open('/chat');
  const closeChat = () => { if (expanded) nav.open(nav.workspacePath); else closeDock(); };
  const go = (next: string) => {
    nav.open(next);
    const target = nav.table.match(next)?.route;
    if (target?.kind === 'workspace' && target.path === next) void session.invoke('studio.navigate', { route: next }).then(nav.localNavigation);
  };
  return { nav, dock: useDockWidth(), dockOpen, toggleDock: () => setDock(!open), toggleRef, expand, expanded, closeChat, go };
}

function Studio({ api }: { api: StudioApi }) {
  const t = useT();
  const session = useTools(api);
  const shell = useShell(session);
  const access = useLocalAccess(session);
  const { nav, dockOpen, expanded } = shell;
  const diagnostics = useStudioDiagnostics(session, nav.page ?? '');
  const inventory = useChatInventory(api, dockOpen || expanded || nav.page === '/settings');
  const appearance = useAppearance();
  const tools = useToolCatalog(api, nav.registryRevision);
  useWebMcp(api, tools, session.refresh);
  return <AppShell {...shell} session={session} localAccess={access?.localAccess} scheme={appearance.scheme} notice={session.notice && <div className="notice" role="status">{session.notice}</div>}
      palette={<CommandPalette table={nav.table} tools={tools} session={session} go={shell.go}/>}
      approvals={<Approvals model={diagnostics} session={session}/>}
      page={<main className="studio-main" hidden={expanded}>
        <Workspace session={session} nav={nav}/>
        {(nav.page === '/memory' || nav.page === '/activity') && <DiagnosticsPage model={diagnostics} page={nav.page}/>}
        {nav.page === '/appearance' && <AppearancePage appearance={appearance}/>}
        <PreferencePages access={access} page={nav.page} session={session} changed={nav.refreshRegistry} inventory={inventory} go={shell.go}/>
      </main>}
      assistant={<KitErrorBoundary title={t('The assistant could not be shown.')} incident={{ step: 'Show the assistant dock', operation: 'ui.chat' }}>
        <AssistantSurface session={session} inventory={inventory} visible={dockOpen || expanded} expanded={expanded} expand={shell.expand} close={shell.closeChat}/>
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
  const { path: page, viewKey } = nav.workspace.route;
  const Page = pageView[page];
  const ModuleView = viewKey === undefined ? undefined : moduleViews.pages[viewKey];
  const openCanvas = (slug: string) => nav.open('/canvas/' + slug);
  const { read, followJob } = useHostReads(session.api, session.refresh);
  const calls = useMemo(() => ({ invoke: session.invoke, read, followJob }), [session.invoke, read, followJob]);
  useEffect(() => showPageSnapshot(page === nav.page), [page, nav.page]);
  return <div hidden={page !== nav.page}><KitErrorBoundary key={page} title={t('This workspace page could not be shown.')}
    incident={{ step: 'Show workspace page', operation: 'ui.page' }}>
    {Page && <Page session={session} slug={nav.slug} openCanvas={openCanvas} slots={nav.slots}/>}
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
  createRoot(root).render(<UiKitProvider kit={uiKit}><I18nProvider dictionaries={dictionaries} initialLocale="en">
    <ShellBoundary fallback={<ShellFallback/>}>
      <ResourcesProvider api={api}><Studio api={api}/></ResourcesProvider>
    </ShellBoundary>
  </I18nProvider></UiKitProvider>);
}
