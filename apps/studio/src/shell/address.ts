import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { readPreference, savePreference } from '../shared/preferences.js';

/** Fired after Studio itself changes the address; the browser only reports Back and Forward. */
export const addressEvent = 'sanaa:address';
let end = 0;

export const historyPosition = () => Number(history.state?.sanaaPosition) || 0;
/** The furthest position reached, so Forward can be greyed out. Kept across a reload. */
export const historyEnd = () => Math.max(historyPosition(), Number(readPreference('navigation.end', String(end))) || 0);
export const currentAddress = () => location.pathname + location.search + location.hash;

export function openAddress(next: string, { replace = false }: { replace?: boolean } = {}) {
  if (next === currentAddress()) return;
  if (replace) history.replaceState({ sanaaPosition: historyPosition() }, '', next);
  else {
    end = historyPosition() + 1;
    history.pushState({ sanaaPosition: end }, '', next);
    savePreference('navigation.end', String(end));
  }
  window.dispatchEvent(new Event(addressEvent));
}

export function subscribeAddress(change: () => void) {
  window.addEventListener('popstate', change);
  window.addEventListener(addressEvent, change);
  return () => {
    window.removeEventListener('popstate', change);
    window.removeEventListener(addressEvent, change);
  };
}

/** An address is a path with optional query and hash; the origin only makes it parseable. */
export const parseAddress = (address: string) => new URL(address, 'http://studio');

type TabRoute = { route: string; key?: string };
const onRoute = (path: string, route: string) => path === route || path.startsWith(route + '/');

/** The tab an address names, `initial` for an unknown value, or undefined when it shows another page. */
export function addressTab<Id extends string>({ address, route, key = 'tab', ids, initial }:
  TabRoute & { address: string; ids: readonly Id[]; initial: Id }): Id | undefined {
  const url = parseAddress(address);
  if (!onRoute(url.pathname, route)) return undefined;
  const value = url.searchParams.get(key);
  return ids.find(id => id === value) ?? initial;
}

/** The address with a tab chosen. The default tab drops its key, and changing the outer tab drops the inner one. */
export function tabAddress({ address, key = 'tab', id, initial }: { address: string; key?: string; id: string; initial: string }) {
  const url = parseAddress(address);
  if (id === initial) url.searchParams.delete(key);
  else url.searchParams.set(key, id);
  if (key === 'tab') url.searchParams.delete('view');
  return url.pathname + url.search;
}

/** A page's tab, kept in the address. A hidden page keeps its last tab and never moves the address. */
export function useAddressTab<const Id extends string>({ route, key = 'tab', ids, initial }:
  { route: string; key?: string; ids: readonly Id[]; initial: NoInfer<Id> }): [Id, (id: Id) => void] {
  const address = useSyncExternalStore(subscribeAddress, currentAddress, () => '');
  const shown = address ? addressTab({ address, route, key, ids, initial }) : undefined;
  const kept = useRef<Id>(initial);
  const [, redraw] = useState(0);
  if (shown !== undefined) kept.current = shown;
  const select = useCallback((id: Id) => {
    const now = currentAddress();
    if (onRoute(parseAddress(now).pathname, route)) return openAddress(tabAddress({ address: now, key, id, initial }));
    kept.current = id;
    redraw(value => value + 1);
  }, [route, key, initial]);
  return [shown ?? kept.current, select];
}
