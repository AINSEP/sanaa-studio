import { useCallback, useContext, useEffect, useMemo, useRef, useState, createElement, type ReactNode } from 'react';
import { FetchQueryProvider, useCachedLoader, useFetchQuery, useFetchQueryScope, useInvalidate } from '@jini-ai/ui/fetch-query';
import { useT } from '@jini-ai/ui';
import type { z } from 'zod';
import { approvalReloadMessage, type Failure, type BuiltinWorkspacePath, type ModulePath } from '@sanaa/contracts';
import { isUnusableReply, type StudioApi } from './api.js';
import { jobFollower } from './job-events.js';
import { PageActive } from '../shell/page-slots.js';
import { recordPageSnapshot } from './page-snapshot.js';
import { claimStudioTab, isStudioTabInUse, subscribeStudioTab } from './studio-tab.js';

export type Session = ReturnType<typeof useTools>;
const successNoticeMs = 4_000;
export function useTools(api: StudioApi, useTHook = useT) {
  const t = useTHook();
  const { notice, succeeded, setNotice, setSuccess } = useNotice();
  const [stamp, setStamp] = useState(0);
  const refresh = useCallback(() => setStamp(value => value + 1), []);
  const latest = useRef(0);
  /** The last call that had started when the shown failure arrived. */
  const failedAt = useRef(0);
  const invoke = useCallback(async (id: string, input: unknown, approval?: string) => {
    const call = ++latest.current;
    const fail = (message: string) => { failedAt.current = latest.current; setNotice(message); };
    try {
      const result = await api.invoke(id, input, approval);
      if (!result.ok) {
        if (result.code === 'approval_required') refresh();
        const message = refusalNotice(result, t, approval);
        if (message !== undefined) fail(message);
        return;
      }
      // Only a later action clears a failure. Navigation and calls already running say nothing about it.
      if (call === latest.current && call > failedAt.current && id !== 'studio.navigate') setNotice('');
      refresh();
      return result.value;
    } catch (error) {
      fail(invokeFailureNotice(error, t));
    }
  }, [api, refresh, t, setNotice]);
  return { api, notice, succeeded, setNotice, setSuccess, stamp, invoke, refresh };
}

/**
 * The failure notice for a refused call. None for the owner's own call that now waits for them: the refreshed card asks,
 * and the server's text is for agents. A refused approval (expired, or for other input) is a failure like any other.
 */
function refusalNotice({ code, message, errorId }: { code: string; message: string; errorId?: string }, t: ReturnType<typeof useT>, approval?: string) {
  if (code === 'approval_required' && !approval) return undefined;
  const copy = message === approvalReloadMessage ? t(approvalReloadMessage) : message;
  return copy + (errorId ? ' (' + errorId + ')' : '');
}

function useNotice() {
  const [message, setMessage] = useState({ notice: '', succeeded: false });
  /** A notice is a failure unless it says otherwise. */
  const setNotice = useCallback((text: string) => setMessage({ notice: text, succeeded: false }), []);
  const setSuccess = useCallback((text: string) => setMessage({ notice: text, succeeded: true }), []);
  // A success needs no answer, so it leaves by itself; a failure stays until the next action.
  useEffect(() => {
    if (!message.succeeded) return;
    const timer = setTimeout(() => {
      setMessage(current => current === message ? { notice: '', succeeded: false } : current);
    }, successNoticeMs);
    return () => clearTimeout(timer);
  }, [message]);
  return { ...message, setNotice, setSuccess };
}

/** The notice for a tool call that threw. A coded reply error means the server answered; other Errors mean it did not. */
export function invokeFailureNotice(error: unknown, t: (key: string) => string) {
  if (!(error instanceof Error)) return t('The action did not finish.');
  if (isUnusableReply(error)) return t('The local server sent a reply Studio could not use.');
  return t('Studio could not reach the local server.');
}

type ReadRequest<T> = { api: StudioApi; id: string; args: string; schema: z.ZodType<T>; stamp: number; pollStamp?: number; enabled?: boolean; load?: () => Promise<T> };
export type ReadState<T> = { value?: T; error?: Error; loading: boolean; retry(): void };

/** The server's own reason, or that its answer did not fit. Anything else never reached it. */
export class ReadFailure extends Error {
  constructor(message: string, readonly code?: Failure['code']) { super(message); }
}

// Studio talks to this computer: losing the internet must not pause reads, and focus never refreshed them.
const readEnvironment = { isOnline: () => true, subscribeOnline: () => () => undefined, subscribeFocus: () => () => undefined };

// Static renders never mount the provider, so their disposable cache needs no eviction timers.
const staticReadTiming = { scheduler: { schedule: () => undefined, cancel: () => undefined } };

export function ReadProvider({ children }: { children?: ReactNode }) {
  const timing = typeof window === 'undefined' ? staticReadTiming : {};
  return createElement(FetchQueryProvider, { environment: readEnvironment, children, ...timing });
}

/** The one door to Jini's fetch cache. A failed re-read keeps the last good value. */
export function useReadState<T>(required: ReadRequest<T>): ReadState<T> {
  const { api, id, args, schema, stamp, enabled = true } = required;
  const scope = useFetchQueryScope({ owner: api });
  const fetch = async () => required.load ? { value: await required.load() } : readTool(api, { id, args, schema });
  const key = [scope, id, args];
  const query = useFetchQuery({ key, fetch }, { enabled, staleTime: 0 });
  const loader = useCachedLoader({ key, fetch }, { staleTime: 0 });
  useReadAgain({ scope, id, args, stamp, enabled, pollStamp: required.pollStamp, poll: loader.load });
  // The answer is cached as sent, so each caller reads it with its own schema.
  // Keep the schema outside the component: one built inline is new on every render, so the answer is parsed again.
  const value = useMemo(() => query.data && schema.safeParse(query.data.value).data, [query.data, schema]);
  if (!enabled) return { loading: false, retry: query.refetch };
  const error = query.error ?? undefined;
  return { value, error, loading: value === undefined && !error, retry: query.refetch };
}

/** A new stamp means something changed: ask again under the same key, so the page does not blank. */
function useReadAgain({ scope, id, args, stamp, enabled, pollStamp, poll }: {
  scope: number; id: string; args: string; stamp: number; enabled: boolean; pollStamp?: number; poll(): Promise<unknown>;
}) {
  const invalidate = useInvalidate();
  const seen = useRef({ stamp, pollStamp });
  useEffect(() => {
    const previous = seen.current;
    seen.current = { stamp, pollStamp };
    if (!enabled) return;
    // An edit replaces even a first load that started before the change.
    if (previous.stamp !== stamp) invalidate({ key: [scope, id, args] });
    // The cache joins any read already running under this key.
    else if (pollStamp !== undefined && previous.pollStamp !== pollStamp) void poll().catch(() => undefined);
  }, [invalidate, scope, id, args, stamp, enabled, pollStamp, poll]);
}

export async function readTool(api: StudioApi, { id, args, schema }: Pick<ReadRequest<unknown>, 'id' | 'args' | 'schema'>) {
  const result = await api.invoke(id, JSON.parse(args));
  if (!result.ok) throw new ReadFailure(result.message + (result.errorId ? ' (' + result.errorId + ')' : ''), result.code);
  if (!schema.safeParse(result.value).success) throw new ReadFailure('Studio could not read the answer.');
  return { value: result.value };
}

export function useRead<T>(required: ReadRequest<T>) {
  return useReadState(required).value;
}

export function usePageContext(required: { api: StudioApi; route: BuiltinWorkspacePath | ModulePath; selected: string[]; visible: string[]; scope?: Record<string, string | null | undefined> }) {
  const serialized = JSON.stringify({ route: required.route, selectedIds: required.selected, visibleIds: required.visible, ...required.scope });
  const { api } = required;
  const active = useContext(PageActive);
  useEffect(() => {
    if (!active) return;
    function publish() {
      if (!isStudioTabInUse()) return;
      void api.invoke('studio.context.set', JSON.parse(serialized)).catch(() => undefined);
    }
    claimStudioTab();
    publish();
    return subscribeStudioTab(publish);
  }, [active, api, serialized]);
  const snapshot = JSON.stringify({ route: required.route, selectedIds: required.selected, ...required.scope });
  useEffect(() => recordPageSnapshot(JSON.parse(snapshot)), [snapshot]);
}

/** Module views call tools through this guard: calls after the view unmounts are dropped, and late results resolve to undefined. */
export function useMountedInvoke<T>(invoke: (id: string, input: unknown) => Promise<T>) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return useMemo(() => async (id: string, input: unknown) => {
    if (!mounted.current) return undefined;
    const result = await invoke(id, input);
    return mounted.current ? result : undefined;
  }, [invoke]);
}

/** A module host's non-refreshing `read` and its `followJob`, bound to the Studio API. */
export function useHostReads(api: StudioApi, refresh: () => void) {
  const read = useMemo(() => Object.assign(async (id: string, input: unknown) => {
    const result = await api.invoke(id, input).catch(() => undefined);
    return result?.ok ? result.value : undefined;
  }, { outcome: api.invoke }), [api]);
  const followJob = useMemo(() => jobFollower(api, refresh), [api, refresh]);
  return { read, followJob };
}

export { useMountedFollow } from './job-follower.js';
