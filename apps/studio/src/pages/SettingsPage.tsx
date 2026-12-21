import { RemixIcon, useT } from '@jini-ai/ui';
import { useState, type MouseEvent } from 'react';
import { ProviderCard, type useChatInventory } from '../shared/chat-providers.js';
import type { Session } from '../shared/hooks.js';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import { LocalAccess, type useLocalAccess } from './LocalAccess.js';
import { StorageSettings } from './storage/StorageSettings.js';
import { PersonalCliSetting } from './PersonalCliSetting.js';
import { PrivacySettings, usePrivacySettings } from './PrivacySettings.js';

const modes = [
  { id: 'runtimes', label: 'Chat runtimes', icon: 'terminal-box-line' },
  { id: 'access', label: 'Local access', icon: 'lock-line' },
  { id: 'privacy', label: 'Privacy', icon: 'shield-check-line' },
  { id: 'storage', label: 'Storage', icon: 'hard-drive-2-line' },
] as const;
type Mode = (typeof modes)[number]['id'];

export function SettingsPage({ inventory, session, openAppearance, access, useTHook = useT, usePrivacySettingsHook = usePrivacySettings }: {
  access?: ReturnType<typeof useLocalAccess>; useTHook?: typeof useT; usePrivacySettingsHook?: typeof usePrivacySettings;
  inventory: ReturnType<typeof useChatInventory>; session: Pick<Session, 'api' | 'invoke'>; openAppearance(): void;
}) {
  const t = useTHook();
  const [mode, setMode] = useState<Mode>('runtimes');
  const privacy = usePrivacySettingsHook(session);
  const visitAppearance = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openAppearance();
  };
  return <WorkspaceFrame><section className="page studio-settings">
    <PageHeader eyebrow="Preferences" title="Settings" subtitle="Manage chat runtimes, local access, photo privacy and storage." actions={
      <a className="inline-link" href="/appearance" onClick={visitAppearance}><RemixIcon name="contrast-2-line" size={16}/>{t('Open Appearance')}</a>
    }/>
    <Tabs label="Settings sections" tabs={modes} active={mode} onSelect={setMode}>
      {mode === 'runtimes' && <><ProviderCard model={inventory} useTHook={useTHook}/><PersonalCliSetting model={privacy} useTHook={useTHook}/></>}
      {mode === 'access' && <LocalAccess status={access} session={session} useTHook={useTHook}/>}
      {mode === 'storage' && <StorageSettings session={session} useTHook={useTHook}/>}
      {mode === 'privacy' && <PrivacySettings model={privacy} useTHook={useTHook}/>}
    </Tabs>
  </section></WorkspaceFrame>;
}
