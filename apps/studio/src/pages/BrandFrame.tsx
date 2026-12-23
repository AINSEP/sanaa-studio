import type { ReactNode } from 'react';
import { PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';
import { Tabs } from '../shared/tabs.js';
import { currentAddress, openAddress, tabAddress } from '../shell/address.js';

if (typeof document !== 'undefined') void import('./brand.css');

const sections = [
  { id: 'kit', label: 'Brand Kit', icon: 'palette-line' },
  { id: 'fonts', label: 'Fonts', icon: 'font-size' },
] as const;
type Section = (typeof sections)[number]['id'];

function openSection(id: Section) {
  openAddress(tabAddress({ address: currentAddress(), id, initial: 'kit' }));
}

/** The Brand heading both of its pages share: the two tabs, then the open page's own tools. */
export function BrandFrame({ active, tools, actions, children }: { active: Section; tools?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return <Tabs label="Brand sections" tabs={sections} active={active} onSelect={openSection}
    layout={({ list, panels }) => <WorkspaceFrame><section className="page brand-page">
      <PageHeader title="Brand" tabs={<><div className="brand-sections">{list}</div>{tools}</>} actions={actions}/>
      {panels}
    </section></WorkspaceFrame>}>
    {children}
  </Tabs>;
}
