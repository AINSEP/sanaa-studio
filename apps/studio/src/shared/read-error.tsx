import { useT } from '@jini-ai/ui';
import { invokeFailureNotice, ReadFailure, type ReadState } from './hooks.js';

type Failable = Pick<ReadState<unknown>, 'error' | 'retry'>;

/** A failed load, so it never passes for an empty list. Swap for Jini's LoadFailureNotice when we have it. */
export function ReadError({ reads, useTHook = useT }: { reads: readonly Failable[]; useTHook?: typeof useT }) {
  const t = useTHook();
  const failed = reads.filter(read => read.error !== undefined);
  const error = failed[0]?.error;
  if (!error) return null;
  return <div className="notice" role="alert">
    <span>{t('Studio could not load this.')} {error instanceof ReadFailure ? t(error.message) : invokeFailureNotice(error, t)}</span>
    <button type="button" onClick={() => failed.forEach(read => read.retry())}>{t('Try again')}</button>
  </div>;
}
