import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { fallbackPath, type RouteMatch, type RouteTable } from '@sanaa/contracts';
import { navigation, navigationState, type StudioApi } from '../shared/api.js';
import { oneAtATime } from '../shared/one-at-a-time.js';
import { currentAddress, historyEnd, historyPosition, openAddress, parseAddress, subscribeAddress } from './address.js';
import { useRegistry } from './registry.js';

export type Resolution = { state: 'matched'; match: RouteMatch } | { state: 'pending' } | { state: 'fallback' };

/**
 * Resolve a location against the active registry. A known route matches at once. An unknown or module link waits
 * for the first registry snapshot, then falls back to the Library; resolving it never imports module code.
 */
export function resolveRoute(required: { table: RouteTable; path: string; ready: boolean }): Resolution {
  const match = required.table.match(required.path);
  if (match) return { state: 'matched', match };
  return required.ready || required.path === '/' ? { state: 'fallback' } : { state: 'pending' };
}

/** Where an address really leads: a page that is now a tab becomes that tab, and Chat is the Library with its composer. */
export function redirectAddress(table: Pick<RouteTable, 'match'>, address: string): { address: string; chat: boolean } {
  const url = parseAddress(address);
  const route = table.match(url.pathname)?.route;
  if (route?.path === '/chat') return { address: fallbackPath, chat: true };
  if (!route?.tabOf) return { address, chat: false };
  const query = new URLSearchParams({ tab: route.tabOf.tab });
  url.searchParams.forEach((value, key) => { if (key !== 'tab') query.append(key, value); });
  return { address: route.tabOf.path + '?' + query + url.hash, chat: false };
}

/** Whether `current` already shows `target`, so an assistant's navigation need not move anything. */
export function isShowing(table: Pick<RouteTable, 'match' | 'routes'>, target: string, current: string) {
  const [next, now] = [parseAddress(target), parseAddress(current)];
  const route = table.match(next.pathname)?.route.path;
  if (route !== table.match(now.pathname)?.route.path) return false;
  const tab = next.searchParams.get('tab');
  const open = now.searchParams.get('tab');
  if (tab) return tab === open;
  // A tab with an address of its own was its own page, so asking for the parent page leaves it.
  return !table.routes.some(entry => entry.tabOf?.path === route && entry.tabOf?.tab === open);
}

/** The workspace route to report for an address the owner opened, so the assistant's poll agrees with the window. */
export function agentRoute(table: Pick<RouteTable, 'match' | 'routes'>, address: string) {
  const url = parseAddress(redirectAddress(table, address).address);
  const route = table.match(url.pathname)?.route;
  if (route?.kind !== 'workspace' || route.path !== url.pathname) return undefined;
  const tab = url.searchParams.get('tab');
  return table.routes.find(entry => entry.tabOf?.path === route.path && entry.tabOf?.tab === tab)?.path ?? route.path;
}

function here() { return { navigatedAt: performance.now(), address: currentAddress(), index: historyPosition() }; }

export function useNavigation(api: StudioApi) {
  const registry = useRegistry(api);
  const [at, setAt] = useState(() => ({ ...here(), navigatedAt: 0 }));
  const [chatRequests, setChatRequests] = useState(0);
  const requestChat = useCallback(() => setChatRequests(value => value + 1), []);
  const seen = useRef<number | undefined>(undefined);
  const table = useRef(registry.table);
  table.current = registry.table;
  const open = useCallback((next: string) => {
    const target = redirectAddress(table.current, next);
    openAddress(target.address);
    if (target.chat) requestChat();
  }, [requestChat]);
  useEffect(() => {
    if (!history.state?.sanaaPosition) history.replaceState({ sanaaPosition: 0 }, '');
    const apply = () => {
      const next = here();
      setAt(current => current.address === next.address && current.index === next.index ? current : next);
    };
    const stop = subscribeAddress(apply);
    apply();
    return stop;
  }, []);
  useNavigationPoll({ api, open, seen, table, observe: registry.observe });
  const shown = useRedirect({ table: registry.table, address: at.address, ready: registry.ready, chat: requestChat });
  const location = useWorkspaceMemory(registry.table, shown);
  return {
    ...location, navigatedAt: at.navigatedAt, open, chatRequests,
    sidebar: registry.table.sidebar, table: registry.table, registryRevision: registry.revision, slots: registry.slots, refreshRegistry: registry.refresh,
    back: () => history.back(), forward: () => history.forward(), canBack: at.index > 0, canForward: at.index < historyEnd(),
    localNavigation(result: unknown) {
      const response = navigation.safeParse(result).data;
      if (response) seen.current = Math.max(seen.current ?? 0, response.version);
    },
  };
}

/** Rewrites a redirected or unknown address in place, and reports the one to draw meanwhile. */
function useRedirect({ table, address, ready, chat }: { table: RouteTable; address: string; ready: boolean; chat(): void }) {
  const target = redirectAddress(table, address);
  const openChat = target.chat;
  const shown = parseAddress(target.address);
  const resolution = resolveRoute({ table, path: shown.pathname, ready });
  const next = resolution.state === 'fallback' ? fallbackPath : target.address;
  useEffect(() => {
    // Back may have moved on before this runs.
    if (next === address || address !== currentAddress()) return;
    openAddress(next, { replace: true });
    if (openChat) chat();
  }, [next, address, openChat, chat]);
  return { address: next, match: resolution.state === 'matched' ? resolution.match : undefined };
}

/** The page on screen, and the workspace page that stays mounted behind shell pages, with its query. */
function useWorkspaceMemory(table: RouteTable, { address, match }: { address: string; match: RouteMatch | undefined }) {
  const memory = useRef<string>(fallbackPath);
  if (match?.route.kind === 'workspace') memory.current = address;
  const workspace = workspaceRoute(table, memory);
  const query = parseAddress(address).searchParams;
  return {
    page: match?.route.path, address, tab: query.get('tab') ?? undefined,
    workspace, workspaceAddress: memory.current, slug: workspace.params.slug,
    /** A navigation entry for the remembered workspace page returns to where the owner was in it. */
    hrefFor: (path: string) => path === workspace.route.path ? memory.current : path,
  };
}

/** A removed route unmounts and the Library takes its place. */
function workspaceRoute(table: RouteTable, memory: RefObject<string>): RouteMatch {
  const match = table.match(parseAddress(memory.current).pathname);
  if (match?.route.kind === 'workspace') return match;
  memory.current = fallbackPath;
  const library = table.match(fallbackPath);
  if (!library) throw new Error('The route registry has no Library page.');
  return library;
}

/**
 * Records a polled navigation version and says whether to open its page. `before` is what had been seen when the request
 * was sent. A lower version, with nothing seen meanwhile, is a restarted server's: counting starts again from it without
 * opening its page, since a fresh server reports the Library and the owner must stay where they are.
 */
function hearVersion(seen: RefObject<number | undefined>, before: number | undefined, version: number) {
  const last = seen.current;
  const restarted = last !== undefined && last === before && version < last;
  if (!restarted && last !== undefined && version <= last) return false;
  seen.current = version;
  return !restarted && last !== undefined;
}

function useNavigationPoll(required: {
  api: StudioApi; open(next: string): void; seen: RefObject<number | undefined>; table: RefObject<RouteTable>; observe(revision: number): void;
}) {
  const { api, open, seen, table, observe } = required;
  useEffect(() => {
    let active = true;
    const poll = oneAtATime(async () => {
      const before = seen.current;
      if (!document.hidden) await api.request('/api/navigation').then(res => res.json()).then(raw => {
        if (!active) return;
        const value = navigationState.parse(raw);
        observe(value.registryRevision);
        if (!hearVersion(seen, before, value.version)) return;
        const target = redirectAddress(table.current, value.route).address;
        if (!isShowing(table.current, target, currentAddress())) open(target);
      }).catch(() => undefined);
    });
    void poll();
    const timer = setInterval(poll, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [api, open, seen, table, observe]);
}
