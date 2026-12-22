import type { RouteTable, SidebarEntry } from '@sanaa/contracts';
import type { InstalledPage } from './ModulesList.js';

/** Module pages are reached through the one Modules entry, so it stands for all of them. */
export const isCurrentPlace = (path: string, page: string | undefined) => path === page || (path === '/modules' && !!page?.startsWith('/modules/'));
/** The entries the bar shows, in its order: every sidebar route except the module pages behind the Modules entry. */
export function navPlaces(sidebar: readonly SidebarEntry[]) {
  return sidebar.filter(entry => entry.group !== 'modules' || entry.path === '/modules');
}
type Pages = Pick<RouteTable, 'sidebar' | 'get'>;

/**
 * Each installed module's sidebar pages, by module id. The first is the one that stands for the module: its editor
 * page, or else its first page.
 */
export function modulePages(table: Pages) {
  const modules = new Map<string, SidebarEntry[]>();
  for (const entry of table.sidebar) {
    if (entry.group !== 'modules' || entry.path === '/modules') continue;
    const id = entry.path.split('/')[2]!;
    const pages = modules.get(id) ?? [];
    modules.set(id, table.get(entry.path)?.editor ? [entry, ...pages] : [...pages, entry]);
  }
  return modules;
}

/** One entry per installed module for the module switchers, current on any of that module's pages. */
export function installedPages(table: Pages, page: string | undefined): InstalledPage[] {
  return [...modulePages(table)].map(([id, pages]) => {
    const { path, label } = pages[0]!;
    return { path, label, current: !!page?.startsWith('/modules/' + id + '/') };
  });
}
