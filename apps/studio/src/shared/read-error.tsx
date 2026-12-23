import { useT } from '@jini-ai/ui';
import { LoadFailureNotice } from '@jini-ai/ui/panel-kit';
import { invokeFailureNotice, ReadFailure, type ReadState } from './hooks.js';

type Failable = Pick<ReadState<unknown>, 'error' | 'retry'>;

/** A failed load, so it never passes for an empty list. */
export function ReadError({ reads, useTHook = useT }: { reads: readonly Failable[]; useTHook?: typeof useT }) {
  const t = useTHook();
  const failed = reads.filter(read => read.error !== undefined);
  const error = failed[0]?.error;
  if (!error) return null;
  return <LoadFailureNotice size="inline" message={t('Studio could not load this.')}
    detail={error instanceof ReadFailure ? t(error.message) : invokeFailureNotice(error, t)}
    onRetry={() => failed.forEach(read => read.retry())} retryLabel={t('Try again')} retryingLabel={t('Trying again…')}/>;
}
