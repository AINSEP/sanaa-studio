import { TooltipLayer, useT } from '@jini-ai/ui';
import type { CSSProperties, ReactNode } from 'react';
import type { ColorScheme, CraftEditorPage } from '@sanaa/contracts';
import version from '../../package.json' with { type: 'json' };
import { openCommandPalette } from '../command-palette/CommandPalette.js';
import { editorVariables, type EditorPanel } from '../editor-frame/index.js';
import { useEditorScheme } from '../editor-frame/startup-theme.js';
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
  nav: Nav; editor: Pick<EditorPanel, 'site' | 'library' | 'beside'> & { column?: { top: number } };
  narrow: boolean; chatShown: boolean; palette?: ReactNode; page: ReactNode; assistant: ReactNode; approvals: ReactNode;
};

/** The shown name of the open tab, when the address names one. */
export function tabLabel(nav: Pick<Nav, 'page' | 'tab' | 'table'>, tabs: readonly MenuItem[], t: (key: string) => string) {
  if (!nav.tab) return undefined;
  const alias = nav.table.routes.find(entry => entry.tabOf?.path === nav.page && entry.tabOf?.tab === nav.tab);
  return alias ? t(alias.label) : tabs.find(tab => tab.id === nav.tab)?.label;
}

export function AppShell(props: ShellProps) {
  const { nav, editor, narrow, page, assistant, approvals } = props;
  const t = useT();
  const column = useRightColumn(!!editor.site);
  const { menus, tabs } = usePageMenus();
  usePageTitle({ table: nav.table, page: nav.page, t, tab: tabLabel(nav, tabs, t) });
  const site = editor.site;
  const surface = useEditorSurface(site, props.scheme);
  const context: MenuContext = {
    t, page: menus, tabs, side: column.side, hasControls: column.hasControls, canBack: nav.canBack, canForward: nav.canForward,
    places: navPlaces(nav.sidebar).map(({ path, label }) => ({ path: nav.hrefFor(path), label, current: isCurrentPlace(path, nav.page) })),
    modules: installedPages(nav.table, nav.page), version: version.version,
    go: props.go, back: nav.back, forward: nav.forward, show: column.show, find: openCommandPalette,
  };
  const close = () => column.close(props.chatShown);
  const press = (side: 'ai' | 'controls') => narrow && column.open && column.side === side ? close() : column.show(side);
  return <div className="studio-shell" {...surface} data-side={column.side} data-column-open={column.open}>
    <NavBar nav={nav} go={props.go} session={props.session} scheme={props.scheme} setScheme={props.setScheme} bell={props.bell} marks={props.marks}/>
    <MenuRow context={context} active={activeSide({ side: column.side, open: column.open, narrow, beside: editor.beside })} press={press}
      editor={site && { site, title: t(nav.table.get(nav.page ?? '')?.label ?? 'Sanaa Studio'), library: editor.library }}/>
    <HeadingOutlet/>
    {page}
    <RightColumn side={column.side} chat={assistant} close={close} place={site && editor.column}/>
    <Toast session={props.session}/>
    {approvals}
    {props.palette}
    <TooltipLayer includeTitleAttributes/>
  </div>;
}

function useEditorSurface(site: CraftEditorPage | undefined, fallback: ColorScheme) {
  const scheme = useEditorScheme(site?.moduleId) ?? fallback;
  if (!site) return { 'data-editor': false };
  return {
    'data-editor': true, 'data-editor-scheme': scheme, 'data-editor-dark': !site.light || undefined,
    style: editorVariables(site) as CSSProperties,
  };
}
