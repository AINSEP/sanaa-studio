import { useT } from '@jini-ai/ui';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';

export function PluginsPage() {
  const t = useT();
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Plugins"/>
    <p className="studio-section-intro">{t('Plugins add features to Studio itself.')}</p>
    <EmptyState icon="plug-line" title="Nothing here yet" detail="Plugins you add to Studio will be listed here."/>
  </section></WorkspaceFrame>;
}
