import { useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ModuleViewHost, MonitoringError } from '@sanaa/contracts';
import { PageActive } from '../shell/page-slots.js';
import { jobSubscription } from './job-events.js';

const visible = () => globalThis.document?.visibilityState !== 'hidden';
const nothing = () => undefined;

function subscribe(visibilityChanged: () => void) {
  globalThis.document?.addEventListener('visibilitychange', visibilityChanged);
  return () => globalThis.document?.removeEventListener('visibilitychange', visibilityChanged);
}

type Follow = ModuleViewHost['followJob'];

/** Pause the stream in a hidden window or retained panel, then resume from the last known job. */
export function useMountedFollow(follow: Follow): Follow {
  const active = useContext(PageActive);
  const visibleWindow = useSyncExternalStore(subscribe, visible, () => true);
  const shown = active && visibleWindow;
  const state = useRef({ shown, mounted: true, jobs: new Set<ReturnType<typeof jobSubscription>>() });
  useLayoutEffect(() => {
    const current = state.current;
    current.mounted = true;
    return () => {
      current.mounted = false;
      for (const job of current.jobs) job(false);
      current.jobs.clear();
    };
  }, []);
  useEffect(() => {
    state.current.shown = shown;
    for (const job of state.current.jobs) job(shown);
  }, [shown]);
  return useCallback((...input) => {
    const current = state.current;
    if (!current.mounted) return nothing;
    const job = jobSubscription(follow, input);
    current.jobs.add(job);
    job(current.shown);
    return () => {
      job(false);
      current.jobs.delete(job);
    };
  }, [follow]);
}

/** A new snapshot can seed the next subscription without restarting the current stream. */
export function useFollowJob({ follow, tool, id, seed, onUpdate }: {
  follow: Follow; tool: string; id?: string; seed?: Exclude<Parameters<Follow>[1], string>;
  onUpdate(value: unknown): void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [issue, setIssue] = useState<{ id: string; tool: string; attempt: number; error: MonitoringError }>();
  const currentJob = useEffectEvent(() => seed);
  const update = useEffectEvent(onUpdate);
  useEffect(() => {
    if (id) return follow(tool, currentJob() ?? id, value => {
      setIssue(undefined);
      update(value);
    }, error => setIssue({ id, tool, attempt, error }));
  }, [follow, id, tool, attempt]);
  // A retry is a new attempt, so the last attempt's problem goes at once.
  return issue && issue.id === id && issue.tool === tool && issue.attempt === attempt
    ? { ...issue.error, retry: () => setAttempt(value => value + 1) } : undefined;
}
