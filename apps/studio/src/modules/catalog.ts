import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { moduleListing, type ModuleListing } from '@sanaa/contracts';
import { z } from 'zod';
import type { StudioApi } from '../shared/api.js';

const listings = z.array(moduleListing);
export const catalogErrorCode = 'MODULE_CATALOG_LOAD_FAILED';
export type CatalogStatus = 'loading' | 'ready' | 'failed';
export type ModuleCatalog = { items?: ModuleListing[]; status: CatalogStatus };
type Update = Dispatch<SetStateAction<ModuleCatalog>>;

export async function refreshModuleCatalog(api: StudioApi, update: Update, signal: AbortSignal) {
  update(current => ({ ...current, status: 'loading' }));
  try {
    const response = await api.request('/api/modules', { signal });
    if (!response.ok) throw new Error(catalogErrorCode);
    const items = listings.parse(await response.json());
    if (signal.aborted) return;
    update({ items, status: 'ready' });
    return items;
  } catch {
    if (!signal.aborted) update(current => ({ ...current, status: 'failed' }));
  }
}

export function useModuleCatalog(api: StudioApi) {
  const [catalog, setCatalog] = useState<ModuleCatalog>({ status: 'loading' });
  const pending = useRef<AbortController | undefined>(undefined);
  // A job can keep its completion callback after the session that started it has gone away.
  const activeApi = useRef<StudioApi | undefined>(undefined);
  useEffect(() => {
    activeApi.current = api;
    return () => {
      activeApi.current = undefined;
      pending.current?.abort();
    };
  }, [api]);
  const refresh = useCallback(async () => {
    if (activeApi.current !== api) return;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    return refreshModuleCatalog(api, setCatalog, controller.signal);
  }, [api]);
  const setItems = useCallback((update: SetStateAction<ModuleListing[] | undefined>) => {
    setCatalog(current => ({ ...current, items: typeof update === 'function' ? update(current.items) : update }));
  }, []);
  return { ...catalog, refresh, setItems };
}
