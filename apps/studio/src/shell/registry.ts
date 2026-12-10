import { useCallback, useEffect, useRef, useState } from 'react';
import { builtinRoutes, createRouteTable, registrySnapshot, type RouteTable } from '@sanaa/contracts';
import type { StudioApi } from '../shared/api.js';

const builtins = createRouteTable(builtinRoutes);
type Active = { revision: number; table: RouteTable };

/**
 * The active route registry. Built-in routes resolve at once from the shared descriptors; the server snapshot
 * replaces them on boot, on window focus and whenever the polled registry revision rises.
 */
export function useRegistry(api: StudioApi) {
  const [active, setActive] = useState<Active>();
  const applied = useRef<number | undefined>(undefined);
  const loading = useRef(false);
  const refresh = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    void api.request('/api/registry').then(res => res.json()).then(raw => {
      const value = registrySnapshot.parse(raw);
      if (applied.current !== undefined && value.revision < applied.current) return;
      const table = createRouteTable(value.routes);
      applied.current = value.revision;
      setActive({ revision: value.revision, table });
    }).catch(() => undefined).finally(() => { loading.current = false; });
  }, [api]);
  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);
  const observe = useCallback((revision: number) => {
    if (applied.current === undefined || revision > applied.current) refresh();
  }, [refresh]);
  return { table: active?.table ?? builtins, ready: active !== undefined, revision: active?.revision, observe };
}
