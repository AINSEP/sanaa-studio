import { useEffect, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { z } from 'zod';
import { approvalSentence, type MemorySnapshot } from '@sanaa/contracts';
import { useAddressTab } from '../shell/address.js';
import { EmptyState, MetricCards, PageHeader } from './page-chrome.js';
import { Tabs } from './tabs.js';
import { ApprovalSummary, useDecision } from './chat-approval.js';
import { useRead, useReadState, type Session } from './hooks.js';
import { formatCpu, formatMemory, CpuFigure, MemoryFigure, ProcessName, ResourceWarnings } from './resource-values.js';
import { useResources } from './resources-state.js';
import { ReadError } from './read-error.js';
import { actionName, activityTime } from './action-names.js';

const approvalSchema = z.array(z.object({ id: z.uuid(), tool: z.string(), label: z.string().optional(),
  subject: approvalSentence.optional(), input: z.unknown(), expiresAt: z.number() }));
const eventSchema = z.array(z.object({ id: z.uuid(), occurred: z.number(), tool: z.string(), state: z.string(), caller: z.enum(['owner', 'agent']) }));

function useDiagnostics(session: Session, useTHook = useT) {
  const t = useTHook();
  const { api, stamp } = session;
  const [approvalStamp, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) tick(value => value + 1); }, 3500);
    return () => clearInterval(timer);
  }, []);
  const approvals = useRead({ api, stamp: stamp + approvalStamp, id: 'studio.approvals.list', args: '{}', schema: approvalSchema });
  // Always read: the bell counts what the assistant did since Activity was last open.
  const activityRead = useReadState({ api, stamp: stamp + approvalStamp, id: 'activity.list', args: '{}', schema: eventSchema });
  return { t, activity: activityRead.value, activityRead, approvals };
}

export function useStudioDiagnostics(session: Session) {
  return useDiagnostics(session);
}

export function DiagnosticsPage({ model, page }: { model: ReturnType<typeof useDiagnostics>; page: '/memory' | '/activity' }) {
  return page === '/memory' ? <MemoryPage/> : <ActivityPage model={model}/>;
}

type Model = ReturnType<typeof useDiagnostics>;
function MemoryPage() {
  const [group, setGroup] = useAddressTab({ route: '/settings', key: 'view', ids: ['app', 'workspace'], initial: 'app' });
  const { memory, watch } = useResources();
  useEffect(() => watch(), [watch]);
  return <Tabs label="Process groups" tabs={[
      { id: 'app', label: 'Studio processes', icon: 'cpu-line', count: memory?.rows.filter(row => row.group === 'app').length },
      { id: 'workspace', label: 'Workspace processes', icon: 'terminal-box-line', count: memory?.rows.filter(row => row.group === 'workspace').length },
    ]} active={group} onSelect={setGroup} layout={({ list, panels }) =>
      <div className="page">
        <PageHeader title="Settings" tabs={list}/>
        {panels}
      </div>
    }>
      <MemoryReadings memory={memory} group={group}/>
  </Tabs>;
}

/** Totals, warnings and one group's processes. */
export function MemoryReadings({ memory, group }: { memory?: MemorySnapshot; group: 'app' | 'workspace' }) {
  const t = useT();
  const rows = memory?.rows.filter(row => row.group === group);
  return <>
    {memory && <MemorySummary memory={memory}/>}
    {rows?.length ? <div className="panel table-panel"><table>
      <thead><tr><th scope="col">{t('Process')}</th><th scope="col">{t('Memory')}</th><th scope="col">{t('CPU')}</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.pid}>
        <td><ProcessName row={row}/><small className="mono">{row.pid}</small><ResourceWarnings {...row}/></td>
        <td className="mono"><MemoryFigure bytes={row.bytes}/> {row.metric === 'rss-approx' && t('(approx. RSS)')}</td>
        <td className="mono"><CpuFigure percent={row.cpuPercent}/></td>
      </tr>)}</tbody>
    </table></div> : <EmptyState icon="cpu-line" title={memory ? 'No processes in this group' : 'Memory unavailable'}/>}
    <p className="resources-note">{t('Memory totals are estimates and can include not-yet-freed memory. CPU uses one core as 100%.')}</p>
  </>;
}

function MemorySummary({ memory }: { memory: MemorySnapshot }) {
  const t = useT();
  const { total } = memory;
  return <>
    <MetricCards metrics={[
      { label: 'Reported memory', icon: 'database-2-line', value: total.bytes === null ? t('Memory unavailable') : formatMemory(total.bytes) },
      { label: 'Reported CPU', icon: 'pulse-line', value: total.cpuPercent === null ? t('CPU unavailable') : formatCpu(total.cpuPercent) },
      { label: 'High CPU', icon: 'alert-line', value: memory.rows.filter(row => row.highCpu).length },
    ]}/>
    {(total.highMemory || total.highCpu) && <p role="status">{t('Sanaa Studio')}<ResourceWarnings {...total}/></p>}
  </>;
}

function activityTitle({ value, loading }: Model['activityRead']) {
  if (value) return 'No recent activity.';
  return loading ? 'Loading activity…' : 'Activity is unavailable.';
}

function ActivityPage({ model }: { model: Model }) {
  const [filter, setFilter] = useAddressTab({ route: '/settings', key: 'view', ids: ['all', 'owner', 'agent'], initial: 'all' });
  const { t, activity } = model;
  const rows = activity?.filter(row => filter === 'all' || row.caller === filter);
  return <Tabs label="Activity filters" tabs={[
      { id: 'all', label: 'All activity', icon: 'pulse-line', count: activity?.length },
      { id: 'owner', label: 'Studio actions', icon: 'user-line', count: activity?.filter(row => row.caller === 'owner').length },
      { id: 'agent', label: 'Assistant actions', icon: 'sparkling-2-line', count: activity?.filter(row => row.caller === 'agent').length },
    ]} active={filter} onSelect={setFilter} layout={({ list, panels }) =>
      <div className="page">
        <PageHeader title="Settings" tabs={list}/>
        {panels}
      </div>
    }>
      <ReadError reads={[model.activityRead]}/>
      {rows?.length ? <div className="panel table-panel"><table>
        <thead><tr><th scope="col">{t('Operation')}</th><th scope="col" className="activity-source">{t('Source')}</th><th scope="col">{t('Status')}</th><th scope="col">{t('Time')}</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td>{actionName(row.tool, t)}</td><td className="activity-source">{t(row.caller === 'owner' ? 'Studio' : 'Assistant')}</td>
          <td><span className="status-badge" data-state={row.state}>{t(row.state)}</span></td>
          <td className="mono">{activityTime(row.occurred)}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon="pulse-line" title={activityTitle(model.activityRead)}/>}
  </Tabs>;
}

export function Approvals({ model, session }: { model: ReturnType<typeof useDiagnostics>; session: Session }) {
  const { t } = model;
  return model.approvals?.length ? <section className="panel flyout" role="dialog" aria-label={t('Review request')}>
    <h2>{t('Review request')}</h2>
    {model.approvals.map(entry => <ApprovalRow key={entry.id} entry={entry} session={session} t={t}/>)}
  </section> : null;
}

export function ApprovalRow({ entry, session, t }: {
  entry: NonNullable<ReturnType<typeof useDiagnostics>['approvals']>[number]; session: Pick<Session, 'invoke'>; t: ReturnType<typeof useDiagnostics>['t'];
}) {
  const decision = useDecision();
  const { invoke } = session;
  // The owner sends the exact server-reviewed arguments, not a chat summary.
  const approve = () => decision.send(() => invoke(entry.tool, entry.input, entry.id));
  const decline = () => decision.send(() => invoke('chat.approval.respond', { id: entry.id, approve: false }));
  return <div className="approval-row">
    <ApprovalSummary entry={entry} t={t}/>
    <div className="approval-row-actions">
      <button type="button" disabled={decision.pending} onClick={approve}>{t('Approve once')}</button>
      <button type="button" disabled={decision.pending} onClick={decline}>{t('Decline')}</button>
    </div>
  </div>;
}
