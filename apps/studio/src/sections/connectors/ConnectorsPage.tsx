import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button, Notice, Select, Spinner, TextField } from '@jini-ai/ui-kit/react';
import { InstalledList } from '../../shared/installed-list.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { failureText, useSection, type SectionSession } from '../../shared/use-section.js';
import { CatalogSearch } from './CatalogSearch.js';
import { connectorsData } from './data.js';

type Data = ReturnType<typeof connectorsData>;
type Row = ReturnType<Data['state']>['rows'][number];

/** The warning put in front of an outside tool's description for the AI; a person already sees where it came from. */
const externalNote = /^\[EXTERNAL TOOL[^\]]*\]\s*/;

/** A connector declared by an agent plugin is named after the plugin, not its address, and is changed there. */
const isSaved = (row: Row) => row.url !== null && row.title === new URL(row.url).hostname;

export function ConnectorsPage({ session }: { session: SectionSession }) {
  const t = useT();
  const { data, state, loaded, busy, act, reload } = useSection(session, connectorsData);
  const [url, setUrl] = useState('');
  async function add(address: string) {
    return Boolean(await act(() => data.install(address), t('Connector added.')));
  }
  const rows = state.rows.map(row => ({
    id: row.id, name: row.title,
    facts: [...row.url ? [row.url] : [], ...isSaved(row) ? [] : [t('Comes with an agent plugin. Change it there.')]],
    toggle: isSaved(row) ? { on: row.status !== 'disabled', change: (on: boolean) => void act(() => data.setEnabled(row.id, on)) } : undefined,
    remove: isSaved(row) ? () => void act(() => data.remove(row.id)) : undefined,
    details: row.status !== 'disabled' ? { label: 'See its tools', content: () => <ConnectorTools serverId={row.id} data={data}/> } : undefined,
  }));
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Connectors"/>
    <p className="studio-section-intro">{t('Connectors are outside services you sign in to.')}</p>
    <section className="panel section-add">
      <h2>{t('Add a connector')}</h2>
      <form className="section-field" onSubmit={event => { event.preventDefault(); void add(url).then(added => { if (added) setUrl(''); }); }}>
        <TextField label={t('Connector address')} type="url" value={url} placeholder="https://" onValueChange={({ value }) => setUrl(value)}/>
        <Button type="submit" className="button-primary" disabled={busy || !url.trim()}>{t('Add connector')}</Button>
      </form>
      <div className="section-actions">
        {data.examples.filter(example => !state.rows.some(row => row.url === example.url)).map(example =>
          <Button key={example.url} variant="secondary" disabled={busy} onPress={() => void add(example.url)}>{t('Add {name}', { name: example.name })}</Button>)}
      </div>
      <CatalogSearch search={data.search} busy={busy} add={address => void add(address)}/>
    </section>
    <InstalledList label="Connectors" rows={rows} loaded={loaded} busy={busy} error={state.error} retry={reload}
      empty={<EmptyState icon="links-line" title="Nothing here yet" detail="Services you sign in to will be listed here."/>}/>
  </section></WorkspaceFrame>;
}

/** Asks the connector which tools it has, with a saved key where the service needs one. Nothing is sent before the press. */
function ConnectorTools({ serverId, data }: { serverId: string; data: Data }) {
  const t = useT();
  const [keys, setKeys] = useState<readonly { id: string; label: string }[]>();
  const [secretId, setSecretId] = useState('');
  const [reply, setReply] = useState<Awaited<ReturnType<Data['tools']>>>();
  const [asking, setAsking] = useState(false);
  async function ask() {
    setAsking(true);
    setReply(await data.tools(serverId, secretId || undefined));
    setAsking(false);
  }
  async function loadKeys() {
    if (keys) return;
    const saved = await data.keys();
    if (saved.ok) setKeys(saved.value);
  }
  return <>
    <div className="section-field" onFocus={() => void loadKeys()} onPointerEnter={() => void loadKeys()}>
      <Select label={t('Saved key')} value={secretId} onValueChange={({ value }) => setSecretId(value)}
        options={[{ value: '', label: t('No key') }, ...(keys ?? []).map(key => ({ value: key.id, label: key.label }))]}/>
      <Button variant="secondary" disabled={asking} onPress={() => void ask()}>{t('List tools')}</Button>
    </div>
    {asking && <Spinner label={t('Loading page')}/>}
    {reply && !reply.ok && <Notice tone="danger">{failureText(reply, t)}</Notice>}
    {reply?.ok && (reply.value.length ? <ul>{reply.value.map(tool => <li key={tool.name}><strong>{tool.name}</strong> {tool.description?.replace(externalNote, '')}</li>)}</ul>
      : <p>{t('This connector offers no tools.')}</p>)}
  </>;
}
