import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { catalogErrorCode, type CatalogStatus } from './catalog.js';

export function CatalogFeedback({ status, retry, menu }: { status: CatalogStatus; retry(): void; menu?: boolean }) {
  const t = useT();
  if (status === 'loading') return <p className="studio-modules-note" role="status">{t('Loading modules…')}</p>;
  if (status !== 'failed') return null;
  return <>
    <p className="studio-modules-note" role="alert">{t('Studio could not load the module catalog. Try again.')} ({catalogErrorCode})</p>
    {menu
      ? <button type="button" role="menuitem" tabIndex={-1} className="studio-modules-manage" onClick={retry}>{t('Retry')}</button>
      : <Button onPress={retry}>{t('Retry')}</Button>}
  </>;
}
