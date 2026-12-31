import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { Failure, Outcome } from '@sanaa/contracts';
import type { StudioApi } from './api.js';
import type { Session } from './hooks.js';

type Listing<State> = { state(): State; refresh(): Promise<unknown> };
/** The part of the session a section page needs. */
export type SectionSession = Pick<Session, 'api' | 'stamp' | 'refresh' | 'setNotice' | 'setSuccess'>;

/**
 * One section's list and its actions. The list is read again after every change in Studio, so an item the assistant
 * adds appears without a reload. A removal comes back as waiting for the owner; the shell's review card asks them.
 */
export function useSection<State, Data extends Listing<State>>(session: SectionSession, create: (api: StudioApi) => Data) {
  const t = useT();
  const data = useMemo(() => create(session.api), [create, session.api]);
  const [read, setRead] = useState(() => ({ state: data.state(), loaded: false }));
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    void data.refresh().then(() => { if (mounted.current) setRead({ state: data.state(), loaded: true }); });
  }, [data, session.stamp]);

  /** Runs one change. Resolves to its value, or undefined when it did not happen. */
  async function act<Value>(run: () => Promise<Outcome<Value>>, done?: string): Promise<{ value: Value } | undefined> {
    setBusy(true);
    try {
      const result = await run();
      if (!result.ok) {
        if (result.code === 'approval_required') session.refresh();
        else session.setNotice(failureText(result, t));
        return undefined;
      }
      if (done) session.setSuccess(done);
      else session.setNotice('');
      session.refresh();
      return { value: result.value };
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return { data, state: read.state, loaded: read.loaded, busy, act, reload: session.refresh };
}

export function failureText({ message, errorId }: Pick<Failure, 'message' | 'errorId'>, t: (key: string) => string) {
  return t(message) + (errorId ? ' (' + errorId + ')' : '');
}
