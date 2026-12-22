import { useEffect, useState } from 'react';
import { retryWhileUnreachable } from '@jini-ai/ui/panel-kit';
import type { CatalogTool, StudioApi } from './api.js';

const empty: readonly CatalogTool[] = [];

export function useToolCatalog(api: StudioApi, revision: number | undefined) {
  const [loaded, setLoaded] = useState<{ api: StudioApi; revision: number; tools: readonly CatalogTool[] }>();
  useEffect(() => {
    if (revision === undefined) return;
    const abort = new AbortController();
    const { signal } = abort;
    void retryWhileUnreachable({ load: () => api.toolCatalog(signal), signal, isUnreachable: () => !signal.aborted }).then(tools => {
      if (!abort.signal.aborted) setLoaded({ api, revision, tools });
    }).catch(() => undefined);
    return () => abort.abort();
  }, [api, revision]);
  return loaded?.api === api && loaded.revision === revision ? loaded.tools : empty;
}
