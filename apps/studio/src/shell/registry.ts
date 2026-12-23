import { useCallback, useEffect, useRef, useState } from 'react';
import { builtinRoutes, createRouteTable, registrySnapshot, type RouteTable, type SlotContribution } from '@sanaa/contracts';
import type { StudioApi } from '../shared/api.js';

const builtins = createRouteTable(builtinRoutes);
type Active = { revision: number; table: RouteTable; slots: readonly SlotContribution[]; installed: readonly string[] };
type Lifetime = { api: StudioApi; controller: AbortController; disposed: boolean; loading: boolean; rerun: boolean };

/**
 * The active route registry. Built-in routes resolve at once from the shared descriptors; the server snapshot
 * replaces them on boot, on window focus and whenever the polled registry revision changes. A refresh asked for while
 * one is loading runs again when it settles, so an install that lands mid-request is never missed. Requests and
 * queued reruns belong to the effect that started them: an api replacement or unmount aborts them and drops them.
 * Loads therefore answer in order, and a lower revision is a restarted server's, which counts from the start again.
 */
export function useRegistry(api: StudioApi) {
  const [active, setActive] = useState<Active>();
  const applied = useRef<number | undefined>(undefined);
  const lifetime = useRef<Lifetime | undefined>(undefined);
  const refresh = useCallback(function load() {
    const current = lifetime.current;
    if (!current || current.disposed || current.api !== api) return;
    if (current.loading) { current.rerun = true; return; }
    current.loading = true;
    void api.request('/api/registry', { signal: current.controller.signal }).then(res => res.json()).then(raw => {
      if (current.disposed) return;
      const value = registrySnapshot.parse(raw);
      applied.current = value.revision;
      setActive({ revision: value.revision, table: createRouteTable(value.routes), slots: value.slots, installed: value.installed });
    }).catch(() => undefined).finally(() => {
      if (current.disposed) return;
      current.loading = false;
      if (current.rerun) { current.rerun = false; load(); }
    });
  }, [api]);
  useEffect(() => {
    const current: Lifetime = { api, controller: new AbortController(), disposed: false, loading: false, rerun: false };
    lifetime.current = current;
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      current.disposed = true;
      current.controller.abort();
      if (lifetime.current === current) lifetime.current = undefined;
      window.removeEventListener('focus', refresh);
    };
  }, [api, refresh]);
  const observe = useCallback((revision: number) => {
    if (revision !== applied.current) refresh();
  }, [refresh]);
  return {
    table: active?.table ?? builtins, slots: active?.slots ?? [], installed: active?.installed ?? [], ready: active !== undefined,
    revision: active?.revision, observe, refresh,
  };
}
