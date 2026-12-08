import { RemixIcon, useT } from '@jini-ai/ui';
import type { ComponentProps, ReactNode } from 'react';

export type Glyph = ComponentProps<typeof RemixIcon>['name'];

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow: string; title: string; subtitle: string; actions?: ReactNode }) {
  const t = useT();
  return <header className="page-heading">
    <div className="page-intro"><div className="breadcrumb"><span>{t(eyebrow)}</span><span aria-hidden="true">/</span><strong>{t(title)}</strong></div><p className="eyebrow">{t(eyebrow)}</p><h1>{t(title)}</h1><p>{t(subtitle)}</p></div>
    {actions && <div className="page-heading-actions">{actions}</div>}
  </header>;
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
