import { useMemo } from 'react';
import { useFetchQueryScope } from '@jini-ai/ui/fetch-query';
import { studioSettings } from '@sanaa/contracts';
import type { StudioApi } from './api.js';

/** The one cache entry for the owner's settings, so the chat dock and the Settings page share a read. */
export function useSettingsQuery(api: StudioApi) {
  const scope = useFetchQueryScope({ owner: api });
  return useMemo(() => ({ key: [scope, 'studio.settings.get'], fetch: async () => {
    const result = await api.invoke('studio.settings.get', {});
    return studioSettings.parse(result.ok ? result.value : undefined);
  } }), [api, scope]);
}
