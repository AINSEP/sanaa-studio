import { TooltipLayer, useT } from '@jini-ai/ui';
import { editorColors, type CraftEditorPage } from '@sanaa/contracts';
import type { CSSProperties, ReactNode } from 'react';
import version from '../../package.json' with { type: 'json' };
import { openCommandPalette } from '../command-palette/CommandPalette.js';
import type { EditorPanel } from '../editor-frame/index.js';
import type { Session } from '../shared/hooks.js';
import { activeSide } from './column-state.js';
import type { MenuContext, MenuItem } from './menus.js';
import { MenuRow } from './MenuRow.js';
import { NavBar, type NavProps } from './NavBar.js';
import type { useNavigation } from './navigation.js';
import { HeadingOutlet, usePageMenus, useRightColumn } from './page-slots.js';
import { usePageTitle } from './page-title.js';
import { installedPages, isCurrentPlace, navPlaces } from './places.js';
import { RightColumn } from './RightColumn.js';
import { Toast } from './Toast.js';

type Nav = ReturnType<typeof useNavigation>;
export type ShellProps = Omit<NavProps, 'nav' | 'session'> & {
  session: Pick<Session, 'api' | 'invoke' | 'notice' | 'succeeded' | 'setNotice'>;
  nav: Nav; editor: Pick<EditorPanel, 'site' | 'library'> & { column?: { top: number } };
  narrow: boolean; palette?: ReactNode; page: ReactNode; assistant: ReactNode; approvals: ReactNode;
};

/** What `editor-surface.css` and the menu row take from the open editor's manifest. */
function editorVariables({ colors = editorColors, menuRow }: CraftEditorPage) {
  return { '--editor-surface': colors.surface, '--editor-field': colors.field,
    ...menuRow && { '--studio-menu-height': menuRow.height + 'px' } } as CSSProperties;
}

/** The tab's own name when the address names one, otherwise the page's. */
export function titleLabel(nav: Pick<Nav, 'page' | 'tab' | 'table'>, tabs: readonly MenuItem[], t: (key: string) => string) {
  const route = nav.page === undefined ? undefined : nav.table.get(nav.page);
  const alias = nav.tab && nav.table.routes.find(entry => entry.tabOf?.path === nav.page && entry.tabOf?.tab === nav.tab);
  if (alias) return t(alias.label);
  return tabs.find(tab => tab.id === nav.tab)?.label ?? t(route?.label ?? 'Sanaa Studio');
}

export function AppShell(props: ShellProps) {
  const { nav, editor, narrow, page, assistant, approvals } = props;
  const t = useT();
  const column = useRightColumn();
  const { menus, tabs } = usePageMenus();
  usePageTitle(titleLabel(nav, tabs, t));
  const site = editor.site;
  const context: MenuContext = {
    t, page: menus, tabs, side: column.side, hasControls: column.hasControls, canBack: nav.canBack, canForward: nav.canForward,
    places: navPlaces(nav.sidebar).map(({ path, label }) => ({ path: nav.hrefFor(path), label, current: isCurrentPlace(path, nav.page) })),
    modules: installedPages(nav.sidebar, nav.page), version: version.version,
    go: props.go, back: nav.back, forward: nav.forward, show: column.show, find: openCommandPalette,
  };
  const press = (side: 'ai' | 'controls') => narrow && column.open && column.side === side ? column.close() : column.show(side);
  return <div className="studio-shell" data-editor={!!site} data-side={column.side} data-column-open={column.open}
    style={site && editorVariables(site)}>
    <NavBar nav={nav} go={props.go} session={props.session} scheme={props.scheme} bell={props.bell} marks={props.marks}/>
    <MenuRow context={context} active={activeSide({ side: column.side, open: column.open, narrow })} press={press}
      editor={site && { site, title: titleLabel(nav, [], t), library: editor.library }}/>
    <HeadingOutlet/>
    {page}
    <RightColumn side={column.side} chat={assistant} close={column.close} top={site && editor.column?.top}/>
    <Toast session={props.session}/>
    {approvals}
    {props.palette}
    <TooltipLayer includeTitleAttributes/>
  </div>;
}
