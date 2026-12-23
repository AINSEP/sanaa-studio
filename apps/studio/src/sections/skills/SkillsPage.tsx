import { useT } from '@jini-ai/ui';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';

export function SkillsPage() {
  const t = useT();
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Skills"/>
    <p className="studio-section-intro">{t('Skills are saved instructions.')}</p>
    <EmptyState icon="sparkling-line" title="Nothing here yet" detail="Instructions you save for the AI to reuse will be listed here."/>
  </section></WorkspaceFrame>;
}
