import { useT } from '@jini-ai/ui';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';

export function ConnectorsPage() {
  const t = useT();
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Connectors"/>
    <p className="studio-section-intro">{t('Connectors are outside services you sign in to.')}</p>
    <EmptyState icon="links-line" title="Nothing here yet" detail="Services you sign in to will be listed here."/>
  </section></WorkspaceFrame>;
}
