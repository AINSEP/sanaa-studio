import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { fallbackPath, type RouteMatch, type RouteTable } from '@sanaa/contracts';
import { navigation, navigationState, type StudioApi } from '../shared/api.js';
import { oneAtATime } from '../shared/one-at-a-time.js';
import { readPreference, savePreference } from '../shared/preferences.js';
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

export function useNavigation(api: StudioApi) {
  const registry = useRegistry(api);
  const [path, setPath] = useState(() => location.pathname);
  const [index, setIndex] = useState(position);
  const end = useRef(Math.max(position(), Number(readPreference('navigation.end', '0')) || 0));
  const workspace = useRef<string>(fallbackPath);
  const seen = useRef<number | undefined>(undefined);
  const table = useRef(registry.table);
  table.current = registry.table;
  const open = useCallback((next: string) => {
    if (location.pathname === next) return;
    const target = position() + 1;
    history.pushState({ sanaaPosition: target }, '', next);
    end.current = target;
    savePreference('navigation.end', String(target));
    setIndex(target);
    setPath(next);
  }, []);
  useEffect(() => {
    if (!history.state?.sanaaPosition) history.replaceState({ sanaaPosition: 0 }, '');
    const apply = () => { setPath(location.pathname); setIndex(position()); };
    window.addEventListener('popstate', apply);
    return () => window.removeEventListener('popstate', apply);
  }, []);
  useNavigationPoll({ api, open, seen, table, observe: registry.observe });
  const resolution = resolveRoute({ table: registry.table, path, ready: registry.ready });
  useEffect(() => {
    if (resolution.state !== 'fallback') return;
    history.replaceState({ sanaaPosition: position() }, '', fallbackPath);
    setPath(fallbackPath);
  }, [resolution.state, path]);
  const match = resolution.state === 'matched' ? resolution.match : undefined;
  if (match?.route.kind === 'workspace') workspace.current = path;
  const workspaceMatch = workspaceRoute(registry.table, workspace);
  return {
    page: match?.route.path, workspace: workspaceMatch, workspacePath: workspace.current, slug: workspaceMatch.params.slug, open,
    sidebar: registry.table.sidebar, table: registry.table, registryRevision: registry.revision, slots: registry.slots, refreshRegistry: registry.refresh,
    back: () => history.back(), forward: () => history.forward(), canBack: index > 0, canForward: index < end.current,
    localNavigation(result: unknown) {
      const response = navigation.safeParse(result).data;
      if (response) seen.current = Math.max(seen.current ?? 0, response.version);
    },
  };
}

/** The last workspace page stays mounted behind shell pages. A removed route unmounts and the Library takes its place. */
function workspaceRoute(table: RouteTable, workspace: RefObject<string>): RouteMatch {
  const match = table.match(workspace.current);
  if (match?.route.kind === 'workspace') return match;
  workspace.current = fallbackPath;
  const library = table.match(fallbackPath);
  if (!library) throw new Error('The route registry has no Library page.');
  return library;
}

function useNavigationPoll(required: {
  api: StudioApi; open(next: string): void; seen: RefObject<number | undefined>; table: RefObject<RouteTable>; observe(revision: number): void;
}) {
  const { api, open, seen, table, observe } = required;
  useEffect(() => {
    let active = true;
    const poll = oneAtATime(async () => {
      if (!document.hidden) await api.request('/api/navigation').then(res => res.json()).then(raw => {
        if (!active) return;
        const value = navigationState.parse(raw);
        observe(value.registryRevision);
        if (seen.current !== undefined && value.version <= seen.current) return;
        if (seen.current !== undefined && table.current.match(location.pathname)?.route.path !== value.route) open(value.route);
        seen.current = value.version;
      }).catch(() => undefined);
    });
    void poll();
    const timer = setInterval(poll, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [api, open, seen, table, observe]);
}
function position() { return Number(history.state?.sanaaPosition) || 0; }
