import { useEffect, useMemo, useRef } from 'react';
import { useCachedLoader, useFetchQuery, useFetchQueryScope, useInvalidate } from '@jini-ai/ui/fetch-query';
import { studioSettings, type SettingsPatch, type StudioSettings } from '@sanaa/contracts';
import type { StudioApi } from './api.js';
import type { Session } from './hooks.js';

/** The one cache entry for the owner's settings, so the chat dock and the Settings page share a read. */
function useSettingsQuery(api: StudioApi) {
  const scope = useFetchQueryScope({ owner: api });
  return useMemo(() => ({ key: [scope, 'studio.settings.get'], fetch: async () => {
    const result = await api.invoke('studio.settings.get', {});
    return studioSettings.parse(result.ok ? result.value : undefined);
  } }), [api, scope]);
}

/** The owner's settings as every open view shows them: read once, read again after a change, and saved into the same cache. */
export function useStudioSettings({ api, invoke, stamp }: Pick<Session, 'api' | 'invoke'> & { stamp?: number }) {
  const query = useSettingsQuery(api);
  const { key } = query;
  const cache = useCachedLoader<StudioSettings>({ key });
  const invalidate = useInvalidate();
  // A new function each render, so a render after the cached answer turns stale still reads again.
  const { data, error, refetch } = useFetchQuery({ key, fetch: () => query.fetch() }, { staleTime: 0 });
  const seen = useRef(stamp);
  useEffect(() => {
    // The chat transport refreshes the session after an assistant reply.
    if (stamp === seen.current) return;
    seen.current = stamp;
    // A change replaces a read that started before it.
    invalidate(query);
  }, [stamp, invalidate, query]);
  return {
    data, error, refetch,
    /** Rejects when the change was not saved; the session's notice says why. */
    async save(patch: SettingsPatch) {
      const value = studioSettings.parse(await invoke('studio.settings.set', patch));
      // Merge only what was saved so an overlapping save of another switch stays visible.
      const saved = Object.fromEntries(Object.keys(patch).map(name => [name, value[name as keyof SettingsPatch]]));
      cache.replace({ value: { ...(cache.peek() ?? value), ...saved } });
      invalidate(query);
    },
  };
}
