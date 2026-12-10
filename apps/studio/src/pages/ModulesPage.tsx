import { useEffect, useState } from 'react';
import { z } from 'zod';
import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { moduleListing, type ModuleListing } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';

const listings = z.array(moduleListing);

/** The owner's module catalog. Add and Remove run the owner-only lifecycle tools, then refresh the route registry at once. */
export function useModules(session: Pick<Session, 'api' | 'invoke'>, changed: () => void) {
  const { api, invoke } = session;
  const [items, setItems] = useState<ModuleListing[]>();
  const [busy, setBusy] = useState<string>();
  useEffect(() => {
    let active = true;
    void api.request('/api/modules').then(res => res.json()).then(raw => { if (active) setItems(listings.parse(raw)); })
      .catch(() => { if (active) setItems([]); });
    return () => { active = false; };
  }, [api]);
  const settle = async (id: string, work: Promise<unknown>) => {
    setBusy(id);
    const next = listings.safeParse(await work).data;
    setBusy(undefined);
    if (next) setItems(next);
    changed();
  };
  return {
    items, busy,
    add: (id: string) => settle(id, invoke('modules.install', { id })),
    remove: (id: string) => settle(id, invoke('modules.uninstall', { id })),
  };
}

export function ModulesPage({ session, changed }: { session: Pick<Session, 'api' | 'invoke'>; changed(): void }) {
  const model = useModules(session, changed);
  return <WorkspaceFrame><section className="page studio-modules">
    <PageHeader eyebrow="Studio" title="Modules" subtitle="Add optional tools to Studio. Modules are free, and removing one takes away everything it added."/>
    {model.items?.length === 0 && <EmptyState icon="apps-2-add-line" title="No modules are available" detail="Optional modules appear here when this build includes them."/>}
    {!!model.items?.length && <ul className="module-list">{model.items.map(item => <ModuleRow key={item.id} item={item} model={model}/>)}</ul>}
  </section></WorkspaceFrame>;
}

function ModuleRow({ item, model }: { item: ModuleListing; model: ReturnType<typeof useModules> }) {
  const t = useT();
  const busy = model.busy !== undefined;
  return <li className="panel module-row" data-agent-element={'module-' + item.id}>
    <div className="module-copy">
      <h2>{t(item.label)}</h2>
      <p>{t(item.description)}</p>
      <p className="module-meta">{t('Version')} {item.version} · {t('Free')} · {item.installed ? t('Installed') : t('Not installed')}</p>
    </div>
    {item.installed
      ? <Button agentHandle={'module-remove-' + item.id} variant="ghost" onPress={() => model.remove(item.id)} disabled={busy}>{t('Remove')}</Button>
      : <Button className="button-primary" agentHandle={'module-add-' + item.id} onPress={() => model.add(item.id)} disabled={busy}>{t('Add')}</Button>}
  </li>;
}
