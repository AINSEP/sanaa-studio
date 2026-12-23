import { useContext, useEffect, useState, type ReactNode } from 'react';
import { PageActive } from '../shell/page-slots.js';

/**
 * A tab's content that stays mounted once opened, so choices and unsaved input survive a tab switch. While another tab
 * is up it counts as an inactive page: it registers no menus or controls. `render` gets the number of returns, to add
 * to a read stamp, because a mounted panel does not read again by itself.
 */
export function KeptPanel({ shown, render }: { shown: boolean; render(returns: number): ReactNode }) {
  const active = useContext(PageActive);
  const [seen, setSeen] = useState({ shown: false, visits: 0 });
  if (seen.shown !== shown) setSeen({ shown, visits: seen.visits + (shown ? 1 : 0) });
  if (!seen.visits) return null;
  return <PageActive value={active && shown}>{render(seen.visits - 1)}</PageActive>;
}

/** For a kept panel whose data the page reads: reads it again each time the panel comes back. */
export function useReadOnReturn(returns: number, refresh: () => void) {
  useEffect(() => { if (returns) refresh(); }, [returns, refresh]);
}
