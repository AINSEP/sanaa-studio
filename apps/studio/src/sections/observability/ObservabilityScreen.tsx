import { createObservabilityClient } from '@jini-ai/observability/client';
import { ObservabilityPage } from '@jini-ai/observability/react';
import { useT } from '@jini-ai/ui';
import { ConfirmDialog } from '@jini-ai/ui-kit/react';
import { useMemo } from 'react';
import type { StudioApi } from '../../shared/api.js';
import { PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { currentAddress, openAddress, tabAddress } from '../../shell/address.js';
import { useConfirm } from './use-confirm.js';

if (typeof document !== 'undefined') void import('@jini-ai/observability/react/styles.css');

/** Studio records local work and launches. Live resources stay on the Memory screen, and nothing is reported or exported. */
const tabs = ['overview', 'comparison', 'pages', 'server', 'database', 'ai', 'jobs', 'errors', 'product-usage'] as const;

/** The open tab lives in the address, so reload and Back keep it. */
function openTab(id: string) {
  openAddress(tabAddress({ address: currentAddress(), id, initial: tabs[0] }));
}

export function ObservabilityScreen({ api, tab }: { api: StudioApi; tab?: string }) {
  const t = useT();
  const data = useMemo(() => createObservabilityClient({ baseUrl: '/api/observability', fetch: api.request }, { clear: true }), [api]);
  const confirmation = useConfirm();
  return <WorkspaceFrame><section className="page">
    <PageHeader title="Observability"/>
    <ObservabilityPage data={data} showTitle={false} tabs={tabs} activeTab={tab ?? tabs[0]} onTabChange={openTab} slots={{ confirm: confirmation.ask }}/>
    <ConfirmDialog open={!!confirmation.request} className="studio-confirm" title={confirmation.request?.title ?? ''}
      consequence={confirmation.request?.message ?? ''} tone="danger" confirmLabel={confirmation.request?.confirmLabel ?? ''} cancelLabel={t('Cancel')}
      agentMayConfirm={false} onConfirm={() => confirmation.answer(true)} onCancel={() => confirmation.answer(false)}/>
  </section></WorkspaceFrame>;
}
