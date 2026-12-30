import { useT } from '@jini-ai/ui';
import type { SidebarEntry } from '@sanaa/contracts';
import markOnDark from '../favicon.png';
import markOnLight from '../brand/mark-dark-tile.png';
import version from '../../package.json' with { type: 'json' };
import type { Session } from '../shared/hooks.js';
import { badgeText, useBell } from './bell.js';
import { followLink } from './follow-link.js';
import { ModulesList } from './ModulesList.js';
import { NavIcon } from './nav-icons.js';
import type { useNavigation } from './navigation.js';
import { installedPages, isCurrentPlace, navPlaces } from './places.js';
import { SchemeButton } from './SchemeButton.js';

type Nav = Pick<ReturnType<typeof useNavigation>, 'page' | 'tab' | 'sidebar' | 'table' | 'hrefFor' | 'refreshRegistry'>;
export type NavProps = {
  nav: Nav; go(address: string): void; session: Pick<Session, 'api' | 'invoke'>; scheme: 'light' | 'dark';
  /** Saves the colour mode the button under Settings asks for. */
  setScheme(scheme: 'light' | 'dark'): void;
  /** Notifications waiting, shown on the bell. */
  bell: Parameters<typeof useBell>[0];
  /** Why Settings wants a look, if it does. */
  marks: readonly string[];
};
const activityAddress = '/settings?tab=activity';

export function NavBar(props: NavProps) {
  const { nav, scheme } = props;
  const t = useT();
  const places = navPlaces(nav.sidebar);
  const inGroup = (...groups: SidebarEntry['group'][]) => places.filter(entry => groups.includes(entry.group))
    .map(entry => entry.path === '/modules' ? <Modules key={entry.path} {...props}/> : <Place key={entry.path} entry={entry} {...props}/>);
  return <nav className="studio-nav" aria-label={t('Workspace routes')}>
    <div className="studio-logo jini-tooltip" data-tooltip={t('Sanaa Studio') + ' · ' + version.version} data-tooltip-placement="right">
      <img data-rail-scheme={scheme} src={scheme === 'dark' ? markOnDark : markOnLight} width="20" height="20" alt={t('Sanaa Studio')}/>
    </div>
    {inGroup('workspace', 'modules')}
    <hr/>
    {inGroup('sections')}
    <hr/>
    {inGroup('monitor')}
    <Bell {...props}/>
    {inGroup('preferences')}
    <SchemeButton scheme={scheme} setScheme={props.setScheme}/>
  </nav>;
}

function Modules({ nav, go, session }: NavProps) {
  return <ModulesList session={session} changed={nav.refreshRegistry} go={go} installed={installedPages(nav.table, nav.page)}
    current={isCurrentPlace('/modules', nav.page)}/>;
}

function Place({ entry, nav, go, marks }: NavProps & { entry: SidebarEntry }) {
  const t = useT();
  const { path, label, icon } = entry;
  const marked = path === '/settings' && marks.length > 0;
  const name = marked ? [t(label), ...marks].join(' · ') : t(label);
  const href = nav.hrefFor(path);
  return <a className="studio-nav-item jini-tooltip" href={href} aria-label={name} data-tooltip={name} data-tooltip-placement="right"
    aria-current={isCurrentPlace(path, nav.page) ? 'page' : undefined} data-agent-element={'nav-' + path.slice(1).replaceAll('/', '-')}
    onClick={event => followLink(event, () => go(href))}>
    <NavIcon path={path} fallback={icon}/>
    {marked && <span className="studio-nav-mark" aria-hidden="true"/>}
  </a>;
}

function Bell({ go, bell: diagnostics, nav }: Pick<NavProps, 'go' | 'bell' | 'nav'>) {
  // Advancing Activity's read timestamp only needs to update the bell.
  const bell = useBell(diagnostics, nav.page === '/settings' && nav.tab === 'activity');
  const t = useT();
  const label = t('Notifications and activity');
  const name = bell ? label + ' (' + badgeText(bell) + ')' : label;
  return <a className="studio-nav-item jini-tooltip" href={activityAddress} aria-label={name} data-tooltip={name} data-tooltip-placement="right"
    data-agent-element="nav-activity" onClick={event => followLink(event, () => go(activityAddress))}>
    <NavIcon path="bell"/>
    {bell > 0 && <span className="studio-nav-badge" aria-hidden="true">{badgeText(bell)}</span>}
  </a>;
}
