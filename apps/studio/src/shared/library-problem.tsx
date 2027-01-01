import { LoadFailureNotice } from '@jini-ai/ui';

type Read = { state: string; message?: string; errorId?: string };

/** A Library read that failed, or stopped part way, so that it never looks like an empty Library. */
export function LibraryProblem({ t, read, retry }: { t(key: string): string; read: Read; retry(): unknown }) {
  if (read.state !== 'failed' && read.state !== 'incomplete') return null;
  const reference = read.errorId
    ? { id: read.errorId, label: t('Error reference'), copy: t('Copy'), copied: t('Copied'), copyFailed: t('Could not copy') }
    : undefined;
  return <LoadFailureNotice size="inline" message={read.state === 'failed' ? t('Studio could not read the Library.') : t('Studio could not read the complete Library list.')}
    detail={read.message && t(read.message)} onRetry={retry} retryLabel={t('Try again')} retryingLabel={t('Trying again…')} reference={reference}/>;
}
