import { useEffect } from 'react';
import type { RouteTable } from '@sanaa/contracts';

const product = 'Sanaa Studio';

export function pageTitle(required: { table: Pick<RouteTable, 'match'>; page: string | undefined; t(key: string): string }) {
  const { table, page, t } = required;
  const label = page === undefined ? undefined : table.match(page)?.route.label;
  return label === undefined ? product : t(label) + ' · ' + product;
}

/** The window, tab and history entry name the page that is open. */
export function usePageTitle(required: Parameters<typeof pageTitle>[0]) {
  const title = pageTitle(required);
  useEffect(() => { document.title = title; }, [title]);
}
