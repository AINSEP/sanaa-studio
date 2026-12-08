import { useCallback, useEffect, useRef, useState } from 'react';
import { navigation, route, type Route, type StudioApi } from '../shared/api.js';
import { readPreference, savePreference } from '../shared/preferences.js';

export type ShellRoute = Route | '/chat' | '/settings' | '/appearance' | '/memory' | '/activity';
const auxiliary = new Set<string>(['/chat', '/settings', '/appearance', '/memory', '/activity']);
export function shellRoute(path: string): ShellRoute {
  const prefix = '/' + (path.split('/')[1] ?? '');
  if (auxiliary.has(prefix)) return prefix as ShellRoute;
  return route.safeParse(prefix).data ?? '/library';
}

export function useNavigation(api: StudioApi) {
  const [path, setPath] = useState(() => location.pathname);
  const [index, setIndex] = useState(position);
  const end = useRef(Math.max(position(), Number(readPreference('navigation.end', '0')) || 0));
  const workspace = useRef('/library');
  const seen = useRef<number | undefined>(undefined);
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
    if (!history.state?.sanaaPosition) history.replaceState({ sanaaPosition: 0 }, '', location.pathname);
    const apply = () => { setPath(location.pathname); setIndex(position()); };
    window.addEventListener('popstate', apply);
    return () => window.removeEventListener('popstate', apply);
  }, []);
  useEffect(() => {
    let active = true;
    const poll = () => {
      if (!document.hidden) void api.request('/api/navigation').then(res => res.json()).then(raw => {
        if (!active) return;
        const value = navigation.parse(raw);
        if (seen.current !== undefined && value.version <= seen.current) return;
        if (seen.current !== undefined && shellRoute(location.pathname) !== value.route) open(value.route);
        seen.current = value.version;
      }).catch(() => undefined);
    };
    poll();
    const timer = setInterval(poll, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [api, open]);
  const page = shellRoute(path);
  if (!auxiliary.has(page)) workspace.current = path;
  return {
    page, workspacePath: workspace.current, slug: workspace.current.split('/')[2], open,
    back: () => history.back(), forward: () => history.forward(), canBack: index > 0, canForward: index < end.current,
    localNavigation(result: unknown) {
      const response = navigation.safeParse(result).data;
      if (response) seen.current = Math.max(seen.current ?? 0, response.version);
    },
  };
}
function position() { return Number(history.state?.sanaaPosition) || 0; }
