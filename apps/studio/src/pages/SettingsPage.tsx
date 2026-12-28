import { useT } from '@jini-ai/ui';
import { ProviderCard, type useChatInventory } from '../shared/chat-providers.js';
import { DiagnosticsPage, type useStudioDiagnostics } from '../shared/diagnostics.js';
import type { Session } from '../shared/hooks.js';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import { currentAddress, openAddress, tabAddress } from '../shell/address.js';
import { HeadingTabList } from '../shell/page-slots.js';
import type { useAppearance } from '../themes/use-appearance.js';
import { DesktopUpdates, desktopUpdateBridge } from './DesktopUpdates.js';
import { EditorReloadSetting } from './EditorReloadSetting.js';
import { AppearancePage } from './AppearancePage.js';
import { LocalAccess, type useLocalAccess } from './LocalAccess.js';
import { PersonalCliSetting } from './PersonalCliSetting.js';
import { PrivacySettings, usePrivacySettings } from './PrivacySettings.js';
import { StorageSettings } from './storage/StorageSettings.js';

if (typeof document !== 'undefined') void import('./settings.css');

const sections = [
  { id: 'runtimes', label: 'Chat runtimes', icon: 'terminal-box-line' },
  { id: 'access', label: 'Local access', icon: 'lock-line' },
  { id: 'privacy', label: 'Privacy', icon: 'shield-check-line' },
  { id: 'storage', label: 'Storage', icon: 'hard-drive-2-line' },
  { id: 'updates', label: 'Desktop updates', icon: 'download-2-line' },
  { id: 'appearance', label: 'Appearance', icon: 'contrast-2-line' },
  { id: 'activity', label: 'Activity', icon: 'pulse-line' },
  { id: 'memory', label: 'Memory', icon: 'cpu-line' },
] as const;
type Section = (typeof sections)[number]['id'];

type Props = {
  access?: ReturnType<typeof useLocalAccess>; inventory: ReturnType<typeof useChatInventory>; session: Pick<Session, 'api' | 'invoke'> & Partial<Pick<Session, 'stamp'>>;
  diagnostics: ReturnType<typeof useStudioDiagnostics>; appearance: ReturnType<typeof useAppearance>;
  useTHook?: typeof useT; usePrivacySettingsHook?: typeof usePrivacySettings;
};

/** The default tab has no query; the others are `?tab=`, so reload and Back keep them. */
function openSection(id: Section) {
  openAddress(tabAddress({ address: currentAddress(), id, initial: 'runtimes' }));
}

/** One page for every preference: a side list of sections, which a narrow window turns into a menu. */
export function SettingsPage({ tab, ...props }: Props & { tab?: string }) {
  const { useTHook = useT } = props;
  const t = useTHook();
  const bridge = desktopUpdateBridge();
  const available = sections.filter(entry => entry.id !== 'updates' || bridge);
  const active = available.find(entry => entry.id === tab)?.id ?? 'runtimes';
  // Activity and Memory draw the heading themselves, with their own tabs in it.
  const ownHeading = active === 'activity' || active === 'memory';
  return <Tabs label="Settings sections" orientation="vertical" tabs={available} active={active} onSelect={openSection}
    layout={({ list, panels }) => <WorkspaceFrame><section className="page studio-settings">
      {!ownHeading && <PageHeader title="Settings"/>}
      <div className="with-side-list">
        <div className="side-list-menu">
          <select aria-label={t('Settings sections')} value={active} onChange={event => openSection(event.currentTarget.value as Section)}>
            {available.map(entry => <option key={entry.id} value={entry.id}>{t(entry.label)}</option>)}
          </select>
        </div>
        <nav className="side-list" aria-label={t('Settings sections')}><HeadingTabList>{list}</HeadingTabList></nav>
        <div className="settings-content">{panels}</div>
      </div>
    </section></WorkspaceFrame>}>
    {active === 'updates' && bridge ? <DesktopUpdates session={props.session} bridge={bridge}/> : <SectionView active={active} {...props}/>}
  </Tabs>;
}

/** Only the open section is mounted, so only it reads anything. */
function SectionView({ active, ...props }: Props & { active: Section }) {
  const { session, useTHook = useT } = props;
  if (active === 'appearance') return <><AppearancePage appearance={props.appearance}/><EditorReload {...props}/></>;
  if (active === 'activity' || active === 'memory') return <DiagnosticsPage model={props.diagnostics} page={active === 'memory' ? '/memory' : '/activity'}/>;
  return <div className="page settings-pane">
    {active === 'runtimes' && <Runtimes {...props}/>}
    {active === 'access' && <LocalAccess status={props.access} session={session} useTHook={useTHook}/>}
    {active === 'privacy' && <Privacy {...props}/>}
    {active === 'storage' && <StorageSettings session={session} useTHook={useTHook}/>}
  </div>;
}

function Runtimes({ inventory, session, useTHook = useT, usePrivacySettingsHook = usePrivacySettings }: Props) {
  const privacy = usePrivacySettingsHook(session);
  return <><ProviderCard model={inventory} useTHook={useTHook}/><PersonalCliSetting model={privacy} useTHook={useTHook}/></>;
}

function EditorReload({ session, useTHook = useT, usePrivacySettingsHook = usePrivacySettings }: Props) {
  return <EditorReloadSetting model={usePrivacySettingsHook(session)} useTHook={useTHook}/>;
}

function Privacy({ session, useTHook = useT, usePrivacySettingsHook = usePrivacySettings }: Props) {
  return <PrivacySettings model={usePrivacySettingsHook(session)} useTHook={useTHook}/>;
}
