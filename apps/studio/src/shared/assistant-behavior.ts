import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChatSettingsDialog } from '@jini-ai/chat/react';
import type { ChatPaneComposerHandle } from '@jini-ai/chat/react/chat-pane';
import type { useT } from '@jini-ai/ui';
import { useCachedLoader, useFetchMutation, useFetchQuery, useFetchQueryScope } from '@jini-ai/ui/fetch-query';
import { settingsDefaults, studioSettings, type StudioSettings } from '@sanaa/contracts';
import type { ComponentProps, RefObject } from 'react';
import type { Session } from './hooks.js';

type BehaviorKey = 'alwaysOn' | 'stopOnExit';
type BehaviorPorts = Pick<ComponentProps<typeof ChatSettingsDialog>, BehaviorKey>;
type Options = {
  session: Pick<Session, 'api' | 'invoke' | 'stamp'>;
  composer: RefObject<Pick<ChatPaneComposerHandle, 'stopRun'> | null>;
  /** How many times someone has put the chat away. */
  exits: number;
  visible: boolean;
  activeRun(): string | undefined;
  t: ReturnType<typeof useT>;
};

export function useAgentBehavior({ session, t, ...chat }: Options) {
  const settings = useBehaviorSettings(session);
  const ports: BehaviorPorts = {
    alwaysOn: useBehaviorSwitch({ key: 'alwaysOn', settings, invoke: session.invoke, t }),
    stopOnExit: useBehaviorSwitch({ key: 'stopOnExit', settings, invoke: session.invoke, t }),
  };
  useStopOnExit(chat, settings.data?.stopOnExit);
  return { ports, reload: settings.refetch };
}

function useStopOnExit({ composer, exits, visible, activeRun }: Omit<Options, 'session' | 't'>, enabled?: boolean) {
  const seen = useRef(exits);
  const pending = useRef<string | undefined>(undefined);
  useEffect(() => {
    const run = activeRun();
    if (visible) pending.current = undefined;
    if (exits !== seen.current) {
      seen.current = exits;
      if (!visible) pending.current = run;
    }
    if (!pending.current || enabled === undefined) return;
    const shouldStop = enabled && pending.current === run;
    pending.current = undefined;
    if (shouldStop) composer.current?.stopRun();
  }, [exits, enabled, visible, composer, activeRun]);
}

function useBehaviorSettings({ api, stamp }: Options['session']) {
  const scope = useFetchQueryScope({ owner: api });
  const key = useMemo(() => [scope, 'studio.agent-behavior'], [scope]);
  const cache = useCachedLoader<StudioSettings>({ key });
  const { data, error, refetch } = useFetchQuery({ key, fetch: async () => {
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
  return { data, error, cache, refetch };
}

function useBehaviorSwitch({ key, settings, invoke, t }: {
  key: BehaviorKey; settings: ReturnType<typeof useBehaviorSettings>; invoke: Session['invoke']; t: Options['t'];
}) {
  const saved = settings.data?.[key] ?? settingsDefaults[key];
  const [requested, setRequested] = useState(saved);
  const mutation = useFetchMutation({ run: async ({ input }: { input: boolean }) => {
    const value = studioSettings.parse(await invoke('studio.settings.set', { [key]: input }));
    // Merge only this switch so an overlapping save of the other switch stays visible.
    settings.cache.replace({ value: { ...(settings.cache.peek() ?? value), [key]: value[key] } });
    settings.refetch();
  } });
  const pending = mutation.status === 'pending';
  const error = mutation.error ? t('Studio could not save this setting.')
    : !settings.data && settings.error ? t('Studio could not load this setting.') : null;
  return { on: pending ? requested : saved, busy: !settings.data || pending, error,
    onChange: ({ on }: { on: boolean }) => {
      setRequested(on);
      void mutation.mutate({ input: on });
    } };
}
