import type { SidebarEntry } from '@sanaa/contracts';
import type { InstalledPage } from './ModulesList.js';

/** Module pages are reached through the one Modules entry, so it stands for all of them. */
export const isCurrentPlace = (path: string, page: string | undefined) => path === page || (path === '/modules' && !!page?.startsWith('/modules/'));
/** The entries the bar shows, in its order: every sidebar route except the module pages behind the Modules entry. */
export function navPlaces(sidebar: readonly SidebarEntry[]) {
  return sidebar.filter(entry => entry.group !== 'modules' || entry.path === '/modules');
}
export function installedPages(sidebar: readonly SidebarEntry[], page: string | undefined): InstalledPage[] {
  return sidebar.filter(entry => entry.group === 'modules' && entry.path !== '/modules')
    .map(({ path, label }) => ({ path, label, current: path === page }));
}
