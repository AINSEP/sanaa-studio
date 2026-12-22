import type { ModuleViewHost } from '@sanaa/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { z } from 'zod';
import type { BuiltinWorkspacePath, ModulePath } from '@sanaa/contracts';
import { isUnusableReply, type StudioApi } from './api.js';
import { jobFollower } from './job-events.js';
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
        fail(result.message + (result.errorId ? ' (' + result.errorId + ')' : ''));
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
/** `error` is the server's message, what the request threw, or null for an answer Studio cannot read. */
export type ReadState<T> = { value?: T; error?: unknown; loading: boolean; retry(): void };
type Outcome<T> = { value?: T; error?: unknown };

export function useReadState<T>(required: ReadRequest<T>): ReadState<T> {
  const { api, id, args, schema, stamp, enabled = true } = required;
  const [state, setState] = useState<Outcome<T> & { id: string; args: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    // A failed refresh keeps the last good answer for the same question.
    const settle = (next: Outcome<T>) => {
      if (active) setState(last => ({ id, args, value: last?.id === id && last.args === args ? last.value : undefined, ...next }));
    };
    void api.invoke(id, JSON.parse(args)).then(result => settle(readOutcome(result, schema))).catch((error: unknown) => settle({ error }));
    return () => { active = false; };
  }, [api, id, args, schema, stamp, enabled, attempt]);
  const retry = useCallback(() => {
    setState(last => last && { ...last, error: undefined });
    setAttempt(value => value + 1);
  }, []);
  return { ...answerFor(state, { id, args, enabled }), retry };
}

function answerFor<T>(state: (Outcome<T> & { id: string; args: string }) | undefined, asked: { id: string; args: string; enabled: boolean }) {
  const { value, error } = asked.enabled && state?.id === asked.id && state.args === asked.args ? state : {} as Outcome<T>;
  return { value, error, loading: asked.enabled && value === undefined && error === undefined };
}

function readOutcome<T>(result: Awaited<ReturnType<StudioApi['invoke']>>, schema: z.ZodType<T>): Outcome<T> {
  if (!result.ok) return { error: result.message + (result.errorId ? ' (' + result.errorId + ')' : '') };
  const parsed = schema.safeParse(result.value);
  return parsed.success ? { value: parsed.data } : { error: null };
}

export function useRead<T>(required: ReadRequest<T>) {
  return useReadState(required).value;
}

export function usePageContext(required: { api: StudioApi; route: BuiltinWorkspacePath | ModulePath; selected: string[]; visible: string[]; scope?: Record<string, string | null | undefined> }) {
  const serialized = JSON.stringify({ route: required.route, selectedIds: required.selected, visibleIds: required.visible, ...required.scope });
  const { api } = required;
  useEffect(() => {
    const invoke = api.invoke;
    void invoke('studio.context.set', JSON.parse(serialized)).catch(() => undefined);
  }, [api, serialized]);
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
