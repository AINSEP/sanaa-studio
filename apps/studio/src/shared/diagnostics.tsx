import { useEffect, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { z } from 'zod';
import { EmptyState, MetricCards, PageHeader, WorkspaceFrame } from './page-chrome.js';
import { Tabs } from './tabs.js';
import { useRead, type Session } from './hooks.js';

const memorySchema = z.object({ rows: z.array(z.object({
  pid: z.number(), group: z.string(), name: z.string(), bytes: z.number().nullable(), metric: z.string(),
  cpuPercent: z.number().nullable(), highCpu: z.boolean(),
})) });
const approvalSchema = z.array(z.object({ id: z.uuid(), tool: z.string(), input: z.unknown(), expiresAt: z.number() }));
const eventSchema = z.array(z.object({ id: z.uuid(), occurred: z.number(), tool: z.string(), state: z.string(), caller: z.enum(['owner', 'agent']) }));

function useDiagnostics(session: Session, page: string, useTHook = useT) {
  const t = useTHook();
  const { api, stamp } = session;

  const memory = useRead({ api, stamp, id: 'diagnostics.memory.get', args: '{}', schema: memorySchema, enabled: page === '/memory' });
  const activity = useRead({ api, stamp, id: 'activity.list', args: '{}', schema: eventSchema, enabled: page === '/activity' });
  const [approvalStamp, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) tick(value => value + 1); }, 3500);
    return () => clearInterval(timer);
  }, []);
  const approvals = useRead({ api, stamp: stamp + approvalStamp, id: 'studio.approvals.list', args: '{}', schema: approvalSchema });
  return { t, memory, activity, approvals };
}

export function useStudioDiagnostics(session: Session, page: string) {
  return useDiagnostics(session, page);
}

export function DiagnosticsPage({ model, page }: { model: ReturnType<typeof useDiagnostics>; page: '/memory' | '/activity' }) {
  return page === '/memory' ? <MemoryPage model={model}/> : <ActivityPage model={model}/>;
}

type Model = ReturnType<typeof useDiagnostics>;
function MemoryPage({ model }: { model: Model }) {
  const [group, setGroup] = useState<'app' | 'workspace'>('app');
  const { t, memory } = model;
  const rows = memory?.rows.filter(row => row.group === group);
  return <Tabs label="Process groups" tabs={[
      { id: 'app', label: 'Studio processes', icon: 'cpu-line', count: memory?.rows.filter(row => row.group === 'app').length },
      { id: 'workspace', label: 'Workspace processes', icon: 'terminal-box-line', count: memory?.rows.filter(row => row.group === 'workspace').length },
    ]} active={group} onSelect={setGroup} layout={({ list, panels }) =>
      <WorkspaceFrame><section className="page">
        <PageHeader eyebrow="Monitor" title="Memory" subtitle="See memory and CPU usage across Studio and its workspace processes."/>
        {list}
        {panels}
      </section></WorkspaceFrame>
    }>
      {memory && <MemorySummary rows={memory.rows}/>}
      {rows?.length ? <div className="panel table-panel"><table>
        <thead><tr><th scope="col">{t('Process')}</th><th scope="col">{t('Memory')}</th><th scope="col">{t('CPU')}</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.pid}>
          <td><strong>{row.name || row.pid}</strong><small className="mono">{row.pid}</small></td>
          <td className="mono">{row.bytes === null ? t('Unavailable') : (row.bytes / 1e6).toFixed(0) + ' MB'} {row.metric === 'rss-approx' && t('(approx. RSS)')}</td>
          <td className="mono">{row.cpuPercent === null ? t('CPU unavailable') : row.cpuPercent.toFixed(0) + '%'} {row.highCpu && <span className="status-badge" data-state="warning">{t('High CPU')}</span>}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon="cpu-line" title={memory ? 'No processes in this group' : 'Checking Studio processes…'}/>}
  </Tabs>;
}

function MemorySummary({ rows }: { rows: NonNullable<Model['memory']>['rows'] }) {
  const memory = rows.reduce((total, row) => total + (row.bytes ?? 0), 0);
  const cpu = rows.reduce((total, row) => total + (row.cpuPercent ?? 0), 0);
  return <MetricCards metrics={[
    { label: 'Reported memory', icon: 'database-2-line', value: rows.some(row => row.bytes !== null) ? (memory / 1e6).toFixed(0) + ' MB' : undefined },
    { label: 'Reported CPU', icon: 'pulse-line', value: rows.some(row => row.cpuPercent !== null) ? cpu.toFixed(0) + '%' : undefined },
    { label: 'High CPU', icon: 'alert-line', value: rows.filter(row => row.highCpu).length },
  ]}/>;
}

function ActivityPage({ model }: { model: Model }) {
  const [filter, setFilter] = useState<'all' | 'owner' | 'agent'>('all');
  const { t, activity } = model;
  const rows = activity?.filter(row => filter === 'all' || row.caller === filter);
  return <Tabs label="Activity filters" tabs={[
      { id: 'all', label: 'All activity', icon: 'pulse-line', count: activity?.length },
      { id: 'owner', label: 'Studio actions', icon: 'user-line', count: activity?.filter(row => row.caller === 'owner').length },
      { id: 'agent', label: 'Assistant actions', icon: 'sparkling-2-line', count: activity?.filter(row => row.caller === 'agent').length },
    ]} active={filter} onSelect={setFilter} layout={({ list, panels }) =>
      <WorkspaceFrame><section className="page">
        <PageHeader eyebrow="Monitor" title="Activity" subtitle="Review recent changes made in Studio or by the assistant."/>
        {list}
        {panels}
      </section></WorkspaceFrame>
    }>
      {rows?.length ? <div className="panel table-panel"><table>
        <thead><tr><th scope="col">{t('Operation')}</th><th scope="col">{t('Source')}</th><th scope="col">{t('Status')}</th><th scope="col">{t('Time')}</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td className="mono">{row.tool}</td><td>{t(row.caller === 'owner' ? 'Studio' : 'Assistant')}</td>
          <td><span className="status-badge" data-state={row.state}>{t(row.state)}</span></td>
          <td className="mono">{new Date(row.occurred).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon="pulse-line" title={activity ? 'No recent activity.' : 'Loading activity…'}/>}
  </Tabs>;
}

export function Approvals({ model, session }: { model: ReturnType<typeof useDiagnostics>; session: Session }) {
  const { t } = model;
  const approve = (entry: NonNullable<typeof model.approvals>[number]) => {
    const { invoke } = session;
    // The owner sends the exact server-reviewed arguments, not a chat summary.
    return invoke(entry.tool, entry.input, entry.id);
  };
  return model.approvals?.length ? <section className="panel flyout" role="dialog" aria-label={t('Review request')}>
    <h2>{t('Review request')}</h2>
    {model.approvals.map(entry => <div key={entry.id}>
      <p>{entry.tool === 'brand.delete' ? t('Delete brand kit') : entry.tool}</p><pre>{JSON.stringify(entry.input, null, 2)}</pre>
      <button type="button" onClick={() => approve(entry)}>{t('Approve once')}</button>
      <button type="button" onClick={() => session.invoke('chat.approval.respond', { id: entry.id, approve: false })}>{t('Decline')}</button>
    </div>)}
  </section> : null;
}
