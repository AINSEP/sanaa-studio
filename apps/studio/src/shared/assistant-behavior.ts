import { useEffect, useMemo, useRef } from 'react';
import type { ChatSettingsDialog } from '@jini-ai/chat/react';
import type { ChatPaneComposerHandle } from '@jini-ai/chat/react/chat-pane';
import { useCachedLoader, useFetchMutation, useFetchQuery, useFetchQueryScope } from '@jini-ai/ui/fetch-query';
import { settingsDefaults, studioSettings, type StudioSettings } from '@sanaa/contracts';
import type { ComponentProps, RefObject } from 'react';
import type { Session } from './hooks.js';

type BehaviorKey = 'alwaysOn' | 'stopOnExit';
type BehaviorPorts = Pick<ComponentProps<typeof ChatSettingsDialog>, BehaviorKey>;
type Options = {
  session: Pick<Session, 'api' | 'invoke' | 'stamp'>;
  composer: RefObject<Pick<ChatPaneComposerHandle, 'stopRun'> | null>;
  close(): void;
};

export function useAgentBehavior({ session, composer, close }: Options) {
  const settings = useBehaviorSettings(session);
  const ports: BehaviorPorts = {
    alwaysOn: useBehaviorSwitch({ key: 'alwaysOn', settings, invoke: session.invoke }),
    stopOnExit: useBehaviorSwitch({ key: 'stopOnExit', settings, invoke: session.invoke }),
  };
  return { ports, close: () => {
    if (settings.data?.stopOnExit) composer.current?.stopRun();
    close();
  } };
}

function useBehaviorSettings({ api, stamp }: Options['session']) {
  const scope = useFetchQueryScope({ owner: api });
  const key = useMemo(() => [scope, 'studio.agent-behavior'], [scope]);
  const cache = useCachedLoader<StudioSettings>({ key });
  const { data, refetch } = useFetchQuery({ key, fetch: async () => {
    const result = await api.invoke('studio.settings.get', {});
    return studioSettings.parse(result.ok ? result.value : undefined);
  } });
  const seen = useRef(stamp);
  useEffect(() => {
    // The chat transport refreshes the session after an assistant reply.
    if (stamp === seen.current) return;
    seen.current = stamp;
    refetch();
  }, [stamp, refetch]);
  return { data, cache, refetch };
}

function useBehaviorSwitch({ key, settings, invoke }: {
  key: BehaviorKey; settings: ReturnType<typeof useBehaviorSettings>; invoke: Session['invoke'];
}) {
  const saved = settings.data?.[key] ?? settingsDefaults[key];
  const mutation = useFetchMutation({ run: async ({ input }: { input: boolean }) => {
    const value = studioSettings.parse(await invoke('studio.settings.set', { [key]: input }));
    // Merge only this switch so an overlapping save of the other switch stays visible.
    settings.cache.replace({ value: { ...(settings.cache.peek() ?? value), [key]: value[key] } });
    settings.refetch();
  } });
  return { on: saved, busy: !settings.data || mutation.status === 'pending',
    onChange: ({ on }: { on: boolean }) => { void mutation.mutate({ input: on }); } };
}
