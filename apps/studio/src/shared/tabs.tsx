import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { RemixIcon, useT } from '@jini-ai/ui';
import { resolveTabBarKeyTarget, resolveTabBarTabIndex } from '@jini-ai/ui/tab-strip';
import type { Glyph } from './page-chrome.js';

type Tab<Id extends string> = { id: Id; label: string; icon: Glyph; count?: number; disabled?: boolean };

export function Tabs<const Id extends string>({ label, tabs, active, onSelect, children, renderPanel, layout }: {
  label: string; tabs: readonly Tab<Id>[]; active: Id; onSelect(id: NoInfer<Id>): void; children?: ReactNode; renderPanel?(id: Id): ReactNode;
  layout?(parts: { list: ReactNode; panels: ReactNode }): ReactNode;
}) {
  const t = useT();
  const base = useId();
  const tabId = (id: string) => base + '-tab-' + id;
  const panelId = (id: string) => base + '-panel-' + id;
  const select = (id: string) => { const tab = tabs.find(item => item.id === id); if (tab) onSelect(tab.id); };
  const navigate = (event: KeyboardEvent<HTMLDivElement>) => moveTabFocus({ event, tabs, active, select });
  const list = <div className="studio-tabs" role="tablist"
    aria-label={t(label)} aria-orientation="horizontal" onKeyDown={navigate}>
      {tabs.map(tab => <button type="button" className="studio-tab" key={tab.id} id={tabId(tab.id)}
        role="tab" aria-selected={tab.id === active} aria-controls={panelId(tab.id)} disabled={tab.disabled}
        tabIndex={resolveTabBarTabIndex({ tabs, activeId: active, tab })} onClick={() => select(tab.id)}>
        <span className="studio-tab-icon" aria-hidden="true"><RemixIcon name={tab.icon} size={16}/></span><span className="studio-tab-label">{t(tab.label)}</span>
        {tab.count !== undefined && <span className="studio-tab-count">{tab.count}</span>}
      </button>)}
    </div>;
  const panels = tabs.map(tab => <div className="studio-tab-panel" key={tab.id} id={panelId(tab.id)}
      role="tabpanel" aria-labelledby={tabId(tab.id)} hidden={tab.id !== active} tabIndex={tab.id === active ? 0 : undefined}>
      {renderPanel ? renderPanel(tab.id) : tab.id === active ? children : null}
    </div>);
  return layout ? layout({ list, panels }) : <>{list}{panels}</>;
}

type TabKeyEvent = Pick<KeyboardEvent<HTMLDivElement>, 'key' | 'target' | 'currentTarget' | 'preventDefault'>;

export function moveTabFocus({ event, tabs, active, select }: {
  event: TabKeyEvent; tabs: readonly { id: string; label: string; disabled?: boolean }[];
  active: string; select(id: string): void;
}) {
  if (!(event.target instanceof Element) || !event.target.closest('[role="tab"]')) return;
  const index = resolveTabBarKeyTarget({ tabs, activeId: active, key: event.key });
  if (index === null || tabs[index] === undefined) return;
  event.preventDefault();
  select(tabs[index].id);
  event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[index]?.focus();
}
