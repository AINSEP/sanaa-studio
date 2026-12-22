import { RemixIcon, useT } from '@jini-ai/ui';
import type { ComponentProps, CSSProperties, MouseEvent, ReactNode, RefObject } from 'react';
import type { LocalAccessMode, SidebarEntry } from '@sanaa/contracts';
import markOnDark from '../favicon.png';
import markOnLight from '../brand/mark-dark-tile.png';
import version from '../../package.json' with { type: 'json' };
import { dockMin, type useDockWidth } from './dock-state.js';
import { LocalAccessIndicator } from '../pages/LocalAccess.js';
import { ResourcesChip } from './ResourcesChip.js';
import { ModulesMenu } from './ModulesMenu.js';
import type { Session } from '../shared/hooks.js';
import type { useNavigation } from './navigation.js';

type Icon = ComponentProps<typeof RemixIcon>['name'];
/** Sidebar groups render in this order; entries come from the active route registry. */
const groups = ['workspace', 'modules', 'monitor', 'preferences'] as const;
type ShellProps = {
  session: Pick<Session, 'api' | 'invoke'>;
  localAccess?: LocalAccessMode; scheme: 'light' | 'dark'; nav: ReturnType<typeof useNavigation>; go(next: string): void;
  dock: ReturnType<typeof useDockWidth>; dockOpen: boolean; toggleDock(): void;
  /** Whether the assistant is showing somewhere other than the dock, such as an editor's AI tab. */
  assistantShown?: boolean; toggleRef: RefObject<HTMLButtonElement | null>;
  palette?: ReactNode; page: ReactNode; assistant: ReactNode; notice: ReactNode; approvals: ReactNode;
};

export function AppShell(props: ShellProps) {
  const { nav, dock, dockOpen, page, assistant, notice } = props;
  const t = useT();
  return <div className="studio-shell" data-dock={dockOpen}
    data-chat-page={nav.page === '/chat'} style={{ '--studio-dock-width': dock.width + 'px' } as CSSProperties}>
    <Sidebar scheme={props.scheme} nav={nav} go={props.go} session={props.session}/>
    <Toolbar {...props}/>
    {notice}
    {page}
    {dockOpen && <div className="studio-dock-resizer" role="separator" tabIndex={0} aria-orientation="vertical"
      aria-label={t('Resize assistant')} aria-controls="studio-assistant" aria-valuemin={dockMin} aria-valuemax={dock.max} aria-valuenow={dock.width}
      onPointerDown={dock.start} onPointerMove={dock.move} onPointerUp={dock.finish} onPointerCancel={dock.finish}
      onLostPointerCapture={dock.finish} onKeyDown={dock.keyResize}/>}
    {assistant}
  </div>;
}

function Sidebar({ scheme, nav, go, session }: Pick<ShellProps, 'scheme' | 'nav' | 'go' | 'session'>) {
  const t = useT();
  const activate = (event: MouseEvent<HTMLAnchorElement>, path: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(path);
  };
  return <aside className="studio-sidebar">
    <div className="studio-brand" title={t('Sanaa Studio') + ' · ' + version.version}>
      <img className="studio-mark" data-rail-scheme={scheme} src={scheme === 'dark' ? markOnDark : markOnLight} width="32" height="32" alt=""/>
    </div>
    <nav aria-label={t('Workspace routes')}>
      {groups.map(group => {
        const entries = nav.sidebar.filter(entry => entry.group === group);
        return entries.length > 0 && <div key={group} className="studio-nav-group">{entries.map(link)}</div>;
      })}
    </nav>
  </aside>;

  function link({ path, label, icon }: SidebarEntry) {
    if (path === '/modules') return <ModulesMenu key={path} session={session} changed={nav.refreshRegistry} go={go} current={nav.page === path}/>;
    return <a key={path} href={path} aria-label={t(label)} title={t(label)}
        aria-current={nav.page === path ? 'page' : undefined} data-agent-element={'nav-' + path.slice(1).replaceAll('/', '-')} onClick={event => activate(event, path)}>
        <RemixIcon name={icon as Icon} size={19}/>
      </a>;
  }
}

function Toolbar({ nav, dockOpen, assistantShown = dockOpen, toggleDock, toggleRef, go, approvals, localAccess, palette }: ShellProps) {
  const t = useT();
  const settings = () => go('/settings');
  const activity = () => go('/activity');
  return <header className="studio-toolbar">
    <div className="studio-toolbar-group">
      <ShellButton label={t('Back')} icon="arrow-left-line" onClick={nav.back} disabled={!nav.canBack}/>
      <ShellButton label={t('Forward')} icon="arrow-right-line" onClick={nav.forward} disabled={!nav.canForward}/>
    </div>
    <span className="toolbar-caption">{t('Sanaa Studio')}</span>
    <div className="studio-toolbar-group">
      {palette}
      <ShellButton label={t('Toggle assistant')} icon="sparkling-2-line" onClick={toggleDock} pressed={assistantShown} buttonRef={toggleRef}
        disabled={nav.page === '/chat'}/>
      <LocalAccessIndicator mode={localAccess}/>
      <ResourcesChip openMemory={() => go('/memory')}/>
      <ShellButton label={t('Settings')} icon="settings-3-line" onClick={settings} pressed={nav.page === '/settings'}/>
      <ShellButton label={t('Notifications and activity')} icon="notification-3-line" onClick={activity} pressed={nav.page === '/activity'}/>
    </div>
    {approvals}
  </header>;
}

function ShellButton({ label, icon, onClick, disabled, pressed, expanded, buttonRef }: {
  label: string; icon: Icon; onClick(): void; disabled?: boolean; pressed?: boolean; expanded?: boolean; buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return <button type="button" ref={buttonRef} aria-label={label} title={label} onClick={onClick} disabled={disabled}
    className="studio-icon-button" aria-pressed={pressed} aria-expanded={expanded}>
    <RemixIcon name={icon} size={19}/>
  </button>;
}
