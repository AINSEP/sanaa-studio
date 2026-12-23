import { useT } from '@jini-ai/ui';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';

export function SecretsPage() {
  const t = useT();
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Secrets"/>
    <p className="studio-section-intro">{t('Secrets are your saved keys.')}</p>
    <EmptyState icon="key-2-line" title="Nothing here yet" detail="Keys you save will be listed here."/>
  </section></WorkspaceFrame>;
}
