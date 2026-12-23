import { KitErrorBoundary, useT } from '@jini-ai/ui';
import { useState, type ReactNode } from 'react';
import { useNoControls } from './page-slots.js';

export function WorkspaceBoundary({ children }: { children: ReactNode }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  useNoControls(failed);
  return <KitErrorBoundary title={t('This workspace page could not be shown.')}
    incident={{ step: 'Show workspace page', operation: 'ui.page' }}
    onError={() => setFailed(true)} onRetry={() => setFailed(false)}>{children}</KitErrorBoundary>;
}
