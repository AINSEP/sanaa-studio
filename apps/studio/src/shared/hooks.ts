import type { ModuleViewHost } from '@sanaa/contracts';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, createElement, type ReactNode } from 'react';
import { FetchQueryProvider, useFetchQuery, useFetchQueryScope, useInvalidate } from '@jini-ai/ui/fetch-query';
import { useT } from '@jini-ai/ui';
import type { z } from 'zod';
import type { BuiltinWorkspacePath, ModulePath } from '@sanaa/contracts';
import { isUnusableReply, type StudioApi } from './api.js';
import { jobFollower } from './job-events.js';
import { PageActive } from '../shell/page-slots.js';
import { recordPageSnapshot } from './page-snapshot.js';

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
        const message = refusalNotice(result, approval);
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
function refusalNotice({ code, message, errorId }: { code: string; message: string; errorId?: string }, approval?: string) {
  if (code === 'approval_required' && !approval) return undefined;
  return message + (errorId ? ' (' + errorId + ')' : '');
}

function useNotice() {
  const [{ notice, succeeded }, setMessage] = useState({ notice: '', succeeded: false });
  /** A notice is a failure unless it says otherwise. */
  const setNotice = useCallback((text: string) => setMessage({ notice: text, succeeded: false }), []);
  const setSuccess = useCallback((text: string) => setMessage({ notice: text, succeeded: true }), []);
  // A success needs no answer, so it leaves by itself; a failure stays until the next action.
  useEffect(() => {
    if (!succeeded) return;
    const timer = setTimeout(() => setNotice(''), successNoticeMs);
    return () => clearTimeout(timer);
  }, [notice, succeeded, setNotice]);
  return { notice, succeeded, setNotice, setSuccess };
}

/** The notice for a tool call that threw. A coded reply error means the server answered; other Errors mean it did not. */
export function invokeFailureNotice(error: unknown, t: (key: string) => string) {
  if (!(error instanceof Error)) return t('The action did not finish.');
  if (isUnusableReply(error)) return t('The local server sent a reply Studio could not use.');
  return t('Studio could not reach the local server.');
}

type ReadRequest<T> = { api: StudioApi; id: string; args: string; schema: z.ZodType<T>; stamp: number; enabled?: boolean };
export type ReadState<T> = { value?: T; error?: Error; loading: boolean; retry(): void };

/** The server's own reason, or that its answer did not fit. Anything else never reached it. */
export class ReadFailure extends Error {}

// Studio talks to this computer: losing the internet must not pause reads, and focus never refreshed them.
const readEnvironment = { isOnline: () => true, subscribeOnline: () => () => undefined, subscribeFocus: () => () => undefined };

export function ReadProvider({ children }: { children?: ReactNode }) {
  return createElement(FetchQueryProvider, { environment: readEnvironment, children });
}

/** The one door to Jini's fetch cache. A failed re-read keeps the last good value. */
export function useReadState<T>(required: ReadRequest<T>): ReadState<T> {
  const { api, id, args, schema, stamp, enabled = true } = required;
  const scope = useFetchQueryScope({ owner: api });
  const fetch = () => readTool(api, { id, args, schema });
  const query = useFetchQuery({ key: [scope, id, args], fetch }, { enabled, staleTime: 0 });
  useReadAgain({ scope, id, args, stamp, enabled });
  // The answer is cached as sent, so each caller reads it with its own schema.
  const value = useMemo(() => query.data && schema.safeParse(query.data.value).data, [query.data]); // Schemas are often built inline.
  if (!enabled) return { loading: false, retry: query.refetch };
  const error = query.error ?? undefined;
  return { value, error, loading: value === undefined && !error, retry: query.refetch };
}

/** A new stamp means something changed: ask again under the same key, so the page does not blank. */
function useReadAgain({ scope, id, args, stamp, enabled }: { scope: number; id: string; args: string; stamp: number; enabled: boolean }) {
  const invalidate = useInvalidate();
  const seen = useRef(stamp);
  useEffect(() => {
    if (seen.current === stamp) return;
    seen.current = stamp;
    // Invalidating also drops a first load that started before the change.
    if (enabled) invalidate({ key: [scope, id, args] });
  }, [invalidate, scope, id, args, stamp, enabled]);
}

async function readTool(api: StudioApi, { id, args, schema }: Pick<ReadRequest<unknown>, 'id' | 'args' | 'schema'>) {
  const result = await api.invoke(id, JSON.parse(args));
  if (!result.ok) throw new ReadFailure(result.message + (result.errorId ? ' (' + result.errorId + ')' : ''));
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
    const tab = globalThis.document;
    const browser = globalThis.window;
    function publish() {
      if (tab && (tab.visibilityState !== 'visible' || !tab.hasFocus())) return;
      void api.invoke('studio.context.set', JSON.parse(serialized)).catch(() => undefined);
    }
    publish();
    browser?.addEventListener?.('focus', publish);
    tab?.addEventListener('visibilitychange', publish);
    return () => {
      browser?.removeEventListener?.('focus', publish);
      tab?.removeEventListener('visibilitychange', publish);
    };
  }, [active, api, serialized]);
  const snapshot = JSON.stringify({ route: required.route, selectedIds: required.selected, ...required.scope });
  useEffect(() => recordPageSnapshot(JSON.parse(snapshot)), [snapshot]);
}

/** Module views call tools through this guard: calls after the view unmounts are dropped, and late results resolve to undefined. */
export function useMountedInvoke(invoke: (id: string, input: unknown) => Promise<unknown>) {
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
  const read = useCallback(async (id: string, input: unknown) => {
    try {
      const result = await api.invoke(id, input);
      return result.ok ? result.value : undefined;
    } catch { return undefined; }
  }, [api]);
  const followJob = useMemo(() => jobFollower(api, refresh), [api, refresh]);
  return { read, followJob };
}

type Follow = ModuleViewHost['followJob'];
/** Module views follow jobs through this guard: every subscription stops when the view unmounts, and none start after. */
export function useMountedFollow(followJob: Follow): Follow {
  const live = useRef(new Set<() => void>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const subscriptions = live.current;
    return () => {
      mounted.current = false;
      for (const stop of subscriptions) stop();
      subscriptions.clear();
    };
  }, []);
  return useCallback((tool, job, onUpdate) => {
    if (!mounted.current) return () => undefined;
    const stop = followJob(tool, job, onUpdate);
    const remove = () => { stop(); live.current.delete(remove); };
    live.current.add(remove);
    return remove;
  }, [followJob]);
}
