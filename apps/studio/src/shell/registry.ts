import { useCallback, useEffect, useRef, useState } from 'react';
import { builtinRoutes, createRouteTable, registrySnapshot, type RouteTable, type SlotContribution } from '@sanaa/contracts';
import type { StudioApi } from '../shared/api.js';

const builtins = createRouteTable(builtinRoutes);
type Active = { revision: number; table: RouteTable; slots: readonly SlotContribution[]; installed: readonly string[] };

/**
 * The active route registry. Built-in routes resolve at once from the shared descriptors; the server snapshot
 * replaces them on boot, on window focus and whenever the polled registry revision rises. A refresh asked for while
 * one is loading runs again when it settles, so an install that lands mid-request is never missed.
 */
export function useRegistry(api: StudioApi) {
  const [active, setActive] = useState<Active>();
  const applied = useRef<number | undefined>(undefined);
  const loading = useRef(false);
  const rerun = useRef(false);
  const refresh = useCallback(function load() {
    if (loading.current) { rerun.current = true; return; }
    loading.current = true;
    void api.request('/api/registry').then(res => res.json()).then(raw => {
      const value = registrySnapshot.parse(raw);
      if (applied.current !== undefined && value.revision < applied.current) return;
      applied.current = value.revision;
      setActive({ revision: value.revision, table: createRouteTable(value.routes), slots: value.slots, installed: value.installed });
    }).catch(() => undefined).finally(() => {
      loading.current = false;
      if (rerun.current) { rerun.current = false; load(); }
    });
  }, [api]);
  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);
  const observe = useCallback((revision: number) => {
    if (applied.current === undefined || revision > applied.current) refresh();
  }, [refresh]);
  return {
    table: active?.table ?? builtins, slots: active?.slots ?? [], installed: active?.installed ?? [], ready: active !== undefined,
    revision: active?.revision, observe, refresh,
  };
}
