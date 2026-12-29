import { useEffect, useRef, useState } from 'react';
import { useChatSettingsDialog, type ChatSettingsDialog } from '@jini-ai/chat/react';
import type { ChatPaneComposerHandle } from '@jini-ai/chat/react/chat-pane';
import type { useT } from '@jini-ai/ui';
import { useCachedLoader, useFetchMutation, useFetchQuery } from '@jini-ai/ui/fetch-query';
import { settingsDefaults, studioSettings, type StudioSettings } from '@sanaa/contracts';
import type { ComponentProps, RefObject } from 'react';
import { useChatExit } from '../shell/page-slots.js';
import { permissionsPort } from './assistant-permissions.js';
import type { Session } from './hooks.js';
import { useSettingsQuery } from './settings-query.js';

type BehaviorPorts = Pick<ComponentProps<typeof ChatSettingsDialog>, 'alwaysOn' | 'stopOnExit' | 'historyCompaction' | 'multipleAgents' | 'permissions'>;
type Options = {
  session: Pick<Session, 'api' | 'invoke' | 'stamp'>;
  composer: RefObject<Pick<ChatPaneComposerHandle, 'stopRun'> | null>;
  visible: boolean;
  activeRun(): string | undefined;
  t: ReturnType<typeof useT>;
};

export function useAgentBehavior({ session, t, ...chat }: Options) {
  const settings = useBehaviorSettings(session);
  // The header remounts when the loading pane is replaced by the conversation pane.
  const dialog = useChatSettingsDialog({});
  const options = { settings, invoke: session.invoke, t };
  const access = useSettingSave(options);
  const ports: BehaviorPorts = {
    alwaysOn: useBehaviorSwitch({ key: 'alwaysOn', ...options }),
    stopOnExit: useBehaviorSwitch({ key: 'stopOnExit', ...options }),
    historyCompaction: useBehaviorSwitch({ key: 'historyCompaction', ...options }),
    multipleAgents: multipleAgentsPort(access),
    permissions: permissionsPort({ access, personal: useSettingSave(options), t }),
  };
  useStopOnExit(chat, settings.data?.stopOnExit);
  return { ports, reload: settings.refetch, dialog };
}

function useStopOnExit({ composer, visible, activeRun }: Omit<Options, 'session' | 't'>, enabled?: boolean) {
  const pending = useRef<string | undefined>(undefined);
  useChatExit(() => {
    const run = activeRun();
    pending.current = enabled === undefined ? run : undefined;
    if (enabled && run) composer.current?.stopRun();
  });
  useEffect(() => {
    if (visible) pending.current = undefined;
    if (!pending.current || enabled === undefined) return;
    const shouldStop = enabled && pending.current === activeRun();
    pending.current = undefined;
    if (shouldStop) composer.current?.stopRun();
  }, [enabled, visible, composer, activeRun]);
}

function useBehaviorSettings({ api, stamp }: Options['session']) {
  const query = useSettingsQuery(api);
  const { key } = query;
  const cache = useCachedLoader<StudioSettings>({ key });
  // A new function each render, so a render after the cached answer turns stale still reads again.
  const { data, error, refetch } = useFetchQuery({ key, fetch: () => query.fetch() });
  const seen = useRef(stamp);
  useEffect(() => {
    // The chat transport refreshes the session after an assistant reply.
    if (stamp === seen.current) return;
    seen.current = stamp;
    refetch();
  }, [stamp, refetch]);
  return { data, error, cache, refetch };
}

export type SettingSave = ReturnType<typeof useSettingSave>;
type SwitchOptions = { settings: ReturnType<typeof useBehaviorSettings>; invoke: Session['invoke']; t: Options['t'] };

/** One saver for the switches that share a busy state and an error line. */
function useSettingSave({ settings, invoke, t }: SwitchOptions) {
  const [requested, setRequested] = useState<Partial<StudioSettings>>({});
  const mutation = useFetchMutation({ run: async ({ input }: { input: Partial<StudioSettings> }) => {
    const value = studioSettings.parse(await invoke('studio.settings.set', input));
    // Merge only what was saved so an overlapping save of another switch stays visible.
    const saved = Object.fromEntries(Object.keys(input).map(key => [key, value[key as keyof StudioSettings]]));
    settings.cache.replace({ value: { ...(settings.cache.peek() ?? value), ...saved } });
    settings.refetch();
  } });
  const pending = mutation.status === 'pending';
  const error = mutation.error ? t('Studio could not save this setting.')
    : !settings.data && settings.error ? t('Studio could not load this setting.') : null;
  const current = { ...settingsDefaults, ...settings.data, ...(pending ? requested : {}) };
  return { current, loaded: Boolean(settings.data), pending, error,
    save(patch: Partial<StudioSettings>) {
      setRequested(patch);
      void mutation.mutate({ input: patch });
    } };
}

function multipleAgentsPort(setting: SettingSave): NonNullable<BehaviorPorts['multipleAgents']> {
  const { cliCapabilities, fullCliAccess } = setting.current;
  return {
    on: cliCapabilities.subagents, busy: !setting.loaded || setting.pending || !fullCliAccess, error: setting.error,
    onChange: ({ on }) => { if (fullCliAccess) setting.save({ cliCapabilities: { ...cliCapabilities, subagents: on } }); },
  };
}

function useBehaviorSwitch({ key, ...options }: SwitchOptions & { key: 'alwaysOn' | 'stopOnExit' | 'historyCompaction' }) {
  const setting = useSettingSave(options);
  return { on: setting.current[key], busy: !setting.loaded || setting.pending, error: setting.error,
    onChange: ({ on }: { on: boolean }) => setting.save({ [key]: on }) };
}
