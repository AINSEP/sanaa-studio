import { RemixIcon, useT } from '@jini-ai/ui';
import type { MouseEvent } from 'react';
import { ProviderCard, type useChatInventory } from '../shared/chat-providers.js';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';

const modes = [{ id: 'runtimes', label: 'Chat runtimes', icon: 'terminal-box-line' }] as const;

export function SettingsPage({ inventory, openAppearance }: {
  inventory: ReturnType<typeof useChatInventory>; openAppearance(): void;
}) {
  const t = useT();
  const visitAppearance = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openAppearance();
  };
  return <WorkspaceFrame><section className="page studio-settings">
    <PageHeader eyebrow="Preferences" title="Settings" subtitle="Manage the installed command-line runtimes behind Studio chat." actions={
      <a className="inline-link" href="/appearance" onClick={visitAppearance}><RemixIcon name="contrast-2-line" size={16}/>{t('Open Appearance')}</a>
    }/>
    <Tabs label="Settings sections" tabs={modes} active="runtimes" onSelect={keepActive}><ProviderCard model={inventory}/></Tabs>
  </section></WorkspaceFrame>;
}

function keepActive() { /* There is one settings section. Appearance is its own route. */ }
