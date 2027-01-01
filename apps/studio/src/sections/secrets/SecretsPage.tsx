import { useEffect, useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button, SecretInput, TextField } from '@jini-ai/ui-kit/react';
import { InstalledList } from '../../shared/installed-list.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { useSection, type SectionSession } from '../../shared/use-section.js';
import { pollWhileVisible } from '../../shared/visible-poll.js';
import { OpenCodeKeys } from '../opencode/index.js';
import { secretsData } from './data.js';

type Data = ReturnType<typeof secretsData>;
type Pending = Extract<Awaited<ReturnType<Data['pending']>>, { ok: true }>['value'][number];
/** How often the page looks for a key the assistant is waiting for. */
const pendingMs = 2_000;

export function SecretsPage({ session }: { session: SectionSession }) {
  const t = useT();
  const { data, state, loaded, busy, act, reload } = useSection(session, secretsData);
  const pending = usePending(data, session.stamp);
  const rows = state.rows.map(row => ({
    id: row.id, name: row.label,
    remove: () => void act(() => data.remove(row)),
    details: { label: 'Replace', content: () => <SecretForm key={row.revision} label={t('New value for {name}', { name: row.label })}
      submit={t('Save new value')} busy={busy} save={value => act(() => data.replace(row, value), t('Key saved.'))}/> },
  }));
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Secrets"/>
    <p className="studio-section-intro">{t('Secrets are your saved keys.')}</p>
    {pending.map(request => <Waiting key={request.entryId} request={request} data={data} busy={busy} act={act}
      name={request.action === 'add' ? request.label : state.rows.find(row => row.id === request.id)?.label ?? request.id}/>)}
    <AddSecret data={data} busy={busy} act={act}/>
    <InstalledList label="Secrets" rows={rows} loaded={loaded} busy={busy} error={state.error} retry={reload}
      empty={<EmptyState icon="key-2-line" title="Nothing here yet" detail="Keys you save will be listed here."/>}/>
    <OpenCodeKeys session={session}/>
  </section></WorkspaceFrame>;
}

type Act = ReturnType<typeof useSection>['act'];

function usePending(data: Data, stamp: number) {
  const [pending, setPending] = useState<{ stamp: number; requests: readonly Pending[] }>({ stamp, requests: [] });
  useEffect(() => {
    const read = () => void data.pending().then(reply => { if (reply.ok) setPending({ stamp, requests: reply.value }); });
    read();
    return pollWhileVisible(read, pendingMs);
  }, [data, stamp]);
  return pending.requests;
}

/** One masked value and its Save button. The value leaves the field as soon as it is sent. */
function SecretForm({ label, submit, busy, save }: { label: string; submit: string; busy: boolean; save(value: string): Promise<unknown> }) {
  const t = useT();
  const [value, setValue] = useState('');
  return <form className="section-field" onSubmit={event => { event.preventDefault(); void save(value); setValue(''); }}>
    <label>{label}<SecretInput label={label} name="secretValue" autoComplete="off" value={value}
      toggleLabels={{ show: t('Show the value'), hide: t('Hide the value') }} onChange={event => setValue(event.currentTarget.value)}/></label>
    <Button type="submit" variant="secondary" disabled={busy || !value}>{submit}</Button>
  </form>;
}

function AddSecret({ data, busy, act }: { data: Data; busy: boolean; act: Act }) {
  const t = useT();
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [endpoint, setEndpoint] = useState('');
  async function add() {
    const entry = { label, value, endpoint: endpoint.trim() || undefined };
    setValue('');
    if (await act(() => data.add(entry), t('Key saved.'))) { setLabel(''); setEndpoint(''); }
  }
  return <form className="panel section-add" onSubmit={event => { event.preventDefault(); void add(); }}>
    <h2>{t('Save a key')}</h2>
    <div className="section-actions">
      {data.examples.map(example => <Button key={example.label} variant="secondary"
        onPress={() => { setLabel(example.label); setEndpoint(example.endpoint ?? ''); }}>{t('Use example: {name}', { name: example.label })}</Button>)}
    </div>
    <TextField label={t('Name')} value={label} onValueChange={({ value: next }) => setLabel(next)}/>
    <label>{t('Key')}<SecretInput label={t('Key')} name="secretValue" autoComplete="off" value={value}
      toggleLabels={{ show: t('Show the value'), hide: t('Hide the value') }} onChange={event => setValue(event.currentTarget.value)}/></label>
    <TextField label={t('Connector address this key is for (optional)')} type="url" value={endpoint} placeholder="https://"
      onValueChange={({ value: next }) => setEndpoint(next)}/>
    <div className="section-actions">
      <Button type="submit" className="button-primary" disabled={busy || !label.trim() || !value}>{t('Save key')}</Button>
    </div>
  </form>;
}

/** The assistant asked for a key. It never sees what is typed here; it only learns that the key was saved. */
function Waiting({ request, name, data, busy, act }: { request: Pending; name: string; data: Data; busy: boolean; act: Act }) {
  const t = useT();
  const [endpoint, setEndpoint] = useState('');
  return <section className="panel section-add" aria-label={t('The assistant asks for a key')}>
    <h2>{t('The assistant asks for a key')}</h2>
    <SecretForm label={request.action === 'add' ? t('Value for {name}', { name }) : t('New value for {name}', { name })} submit={t('Save key')} busy={busy}
      save={value => act(() => data.supply(request.entryId, value, endpoint.trim() || undefined), t('Key saved.'))}/>
    {request.action === 'add' && <TextField label={t('Connector address this key is for (optional)')} type="url" value={endpoint} placeholder="https://"
      onValueChange={({ value }) => setEndpoint(value)}/>}
    <div className="section-actions">
      <Button variant="secondary" disabled={busy} onPress={() => void act(() => data.cancel(request.entryId))}>{t('Do not save')}</Button>
    </div>
  </section>;
}
