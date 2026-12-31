import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@jini-ai/ui';
import type { Failure, Outcome } from '@sanaa/contracts';
import type { StudioApi } from './api.js';
import type { Session } from './hooks.js';

type Listing = { state(): unknown; refresh(): Promise<unknown> };
/** The part of the session a section page needs. */
export type SectionSession = Pick<Session, 'api' | 'stamp' | 'refresh' | 'setNotice' | 'setSuccess'>;

/**
 * One section's list and its actions. The list is read again after every change in Studio, so an item the assistant
 * adds appears without a reload. A removal comes back as waiting for the owner; the shell's review card asks them.
 */
export function useSection<Data extends Listing>(session: SectionSession, create: (api: StudioApi) => Data) {
  const t = useT();
  const data = useMemo(() => create(session.api), [create, session.api]);
  const state = () => data.state() as ReturnType<Data['state']>;
  const [read, setRead] = useState(() => ({ state: state(), stamp: undefined as number | undefined }));
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const { stamp } = session;
  useEffect(() => {
    void data.refresh().then(() => { if (mounted.current) setRead({ state: data.state() as ReturnType<Data['state']>, stamp }); });
  }, [data, stamp]);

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
  return { data, state: read.state, loaded: read.stamp !== undefined, busy, act, reload: session.refresh };
}

export function failureText({ message, errorId }: Pick<Failure, 'message' | 'errorId'>, t: (key: string) => string) {
  return t(message) + (errorId ? ' (' + errorId + ')' : '');
}
