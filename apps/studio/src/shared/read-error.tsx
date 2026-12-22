import { useT } from '@jini-ai/ui';
import { invokeFailureNotice, type ReadState } from './hooks.js';

type Failable = Pick<ReadState<unknown>, 'error' | 'retry'>;

/** Says why a section has no data, or only old data, and offers to ask again. */
export function ReadError({ reads, useTHook = useT }: { reads: readonly Failable[]; useTHook?: typeof useT }) {
  const t = useTHook();
  const failed = reads.filter(read => read.error !== undefined);
  if (!failed.length) return null;
  return <div className="notice" role="alert">
    <span>{readFailure(failed[0]!.error, t)}</span>
    <button type="button" onClick={() => failed.forEach(read => read.retry())}>{t('Try again')}</button>
  </div>;
}

function readFailure(error: unknown, t: (key: string) => string) {
  if (error === null) return t('Studio could not read that answer.');
  return typeof error === 'string' ? error : invokeFailureNotice(error, t);
}
