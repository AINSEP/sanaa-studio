import { RemixIcon, useT } from '@jini-ai/ui';
import type { ComponentProps, ReactNode } from 'react';
import { HeadingSlot, HeadingTabList } from '../shell/page-slots.js';

export type Glyph = ComponentProps<typeof RemixIcon>['name'];

/**
 * The page's title, tabs and actions, drawn in the shell's heading row. `eyebrow` is no longer drawn and `subtitle`
 * is only the title's tooltip.
 */
export function PageHeader({ title, tabs, actions, subtitle }: { title: string; tabs?: ReactNode; actions?: ReactNode; eyebrow?: string; subtitle?: string }) {
  const t = useT();
  return <HeadingSlot><header className="studio-page-header">
    <h1 title={subtitle && t(subtitle)}>{t(title)}</h1>
    {tabs && <HeadingTabList>{tabs}</HeadingTabList>}
    {actions && <div className="page-heading-actions">{actions}</div>}
  </header></HeadingSlot>;
}

export function EmptyState({ icon, title, detail }: { icon: Glyph; title: string; detail?: string }) {
  const t = useT();
  return <div className="empty panel"><span className="empty-icon" aria-hidden="true"><RemixIcon name={icon} size={24}/></span>
    <h2>{t(title)}</h2>{detail && <p>{t(detail)}</p>}
  </div>;
}

export function WorkspaceFrame({ children }: { children: ReactNode }) {
  return <div className="workspace-content">{children}</div>;
}

export function IndexIntro({ title, detail }: { title: string; detail: string }) {
  const t = useT();
  return <div className="index-intro">
    <h2>{t(title)}</h2><p>{t(detail)}</p>
  </div>;
}

type Metric = { label: string; icon: Glyph; value: number | string | undefined };
export function MetricCards({ metrics }: { metrics: readonly Metric[] }) {
  const t = useT();
  return <dl className="metric-grid">
    {metrics.map(({ label, icon, value }) => <div className="metric-card" key={label}>
      <div className="metric-icon" aria-hidden="true"><RemixIcon name={icon} size={17}/></div>
      <dt>{t(label)}</dt><dd>{typeof value === 'number' ? new Intl.NumberFormat().format(value) : value ?? '—'}</dd>
    </div>)}
  </dl>;
}
