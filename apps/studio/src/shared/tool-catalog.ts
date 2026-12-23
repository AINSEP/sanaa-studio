import { useEffect, useState } from 'react';
import { retryWhileUnreachable } from '@jini-ai/ui/panel-kit';
import type { CatalogTool, StudioApi } from './api.js';

const empty: readonly CatalogTool[] = [];
type Loaded = { api: StudioApi; asked: number; revision: number; tools: readonly CatalogTool[] };

/** A list older than the revision the page follows is read once more. The second answer stands, so the page is never left without tools. */
async function readCatalog(api: StudioApi, asked: number, signal: AbortSignal) {
  const first = await api.toolCatalog(signal);
  return first.revision < asked ? api.toolCatalog(signal) : first;
}

/** The tools for the page's registry revision. Tools may change while the list is read, so it keeps the server's revision too. */
export function useToolCatalog(api: StudioApi, revision: number | undefined) {
  const [loaded, setLoaded] = useState<Loaded>();
  useEffect(() => {
    if (revision === undefined) return;
    const abort = new AbortController();
    const { signal } = abort;
    void retryWhileUnreachable({ load: () => readCatalog(api, revision, signal), signal, isUnreachable: () => !signal.aborted }).then(catalog => {
      if (!abort.signal.aborted) setLoaded({ api, asked: revision, ...catalog });
    }).catch(() => undefined);
    return () => abort.abort();
  }, [api, revision]);
  const current = loaded?.api === api && (loaded.asked === revision || loaded.revision === revision);
  return current ? loaded.tools : empty;
}
