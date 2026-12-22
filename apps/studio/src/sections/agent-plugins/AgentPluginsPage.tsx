import { useT } from '@jini-ai/ui';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';

export function AgentPluginsPage() {
  const t = useT();
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Agent Plugins"/>
    <p className="studio-section-intro">{t('Agent plugins give the AI new tools and know-how.')}</p>
    <EmptyState icon="robot-2-line" title="Nothing here yet" detail="Agent plugins you add for the AI will be listed here."/>
  </section></WorkspaceFrame>;
}
