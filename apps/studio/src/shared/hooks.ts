import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { z } from 'zod';
import type { BuiltinWorkspacePath, ModulePath } from '@sanaa/contracts';
import type { StudioApi } from './api.js';

export type Session = ReturnType<typeof useTools>;
export function useTools(api: StudioApi, useTHook = useT) {
  const t = useTHook();
  const [notice, setNotice] = useState('');
  const [stamp, setStamp] = useState(0);
  const refresh = useCallback(() => setStamp(value => value + 1), []);
  const invoke = useCallback(async (id: string, input: unknown, approval?: string) => {
    try {
      const result = await api.invoke(id, input, approval);
      if (!result.ok) {
        if (result.code === 'approval_required') refresh();
        setNotice(result.message + (result.errorId ? ' (' + result.errorId + ')' : ''));
        return;
      }
      setNotice('');
      refresh();
      return result.value;
    } catch (error) {
      setNotice(error instanceof Error ? t('Studio could not reach the local server.') : t('The action did not finish.'));
    }
  }, [api, refresh, t]);
  return { api, notice, setNotice, stamp, invoke, refresh };
}

export function useRead<T>(required: { api: StudioApi; id: string; args: string; schema: z.ZodType<T>; stamp: number; enabled?: boolean }) {
  const { api, id, args, schema, stamp, enabled = true } = required;
  const [value, setValue] = useState<{ id: string; args: string; value?: T }>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void api.invoke(id, JSON.parse(args)).then(result => {
      if (!active) return;
      const parsed = schema.safeParse(result.ok ? result.value : undefined);
      setValue({ id, args, value: parsed.success ? parsed.data : undefined });
    }).catch(() => { if (active) setValue({ id, args }); });
    return () => { active = false; };
  }, [api, id, args, schema, stamp, enabled]);
  return enabled && value?.id === id && value.args === args ? value.value : undefined;
}

export function usePageContext(required: { api: StudioApi; route: BuiltinWorkspacePath | ModulePath; selected: string[]; visible: string[]; scope?: Record<string, string | null | undefined> }) {
  const serialized = JSON.stringify({ route: required.route, selectedIds: required.selected.slice(0, 20), visibleIds: required.visible.slice(0, 100), ...required.scope });
  const { api } = required;
  useEffect(() => {
    const invoke = api.invoke;
    void invoke('studio.context.set', JSON.parse(serialized)).catch(() => undefined);
  }, [api, serialized]);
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
