import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button, TextArea } from '@jini-ai/ui-kit/react';
import { InstalledList } from '../../shared/installed-list.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { failureText, useSection, type SectionSession } from '../../shared/use-section.js';
import { pluginsData } from './data.js';

export function PluginsPage({ session }: { session: SectionSession }) {
  const t = useT();
  const { data, state, loaded, busy, act, reload } = useSection(session, pluginsData);
  const [example] = data.examples;
  const rows = state.rows.map(row => ({
    id: row.pluginId, name: example!.name, description: t('Counts the words in a caption.'), facts: [t('Version {version}', { version: row.version })],
    toggle: { on: row.enabled, change: (on: boolean) => void act(() => data.setEnabled(on)) },
    remove: () => void act(() => data.remove()),
    details: row.enabled ? { label: 'Try it', content: () => <WordCount check={data.check}/> } : undefined,
  }));
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Plugins"/>
    <p className="studio-section-intro">{t('Plugins add features to Studio itself.')}</p>
    {loaded && !state.error && !state.rows.length && <section className="panel section-add">
      <h2>{t('Available to add')}</h2>
      <div className="section-actions">
        <Button className="button-primary" disabled={busy} onPress={() => void act(data.install)}>{t('Add {name}', { name: example!.name })}</Button>
        <small>{t('Counts the words in a caption.')}</small>
      </div>
    </section>}
    <InstalledList label="Plugins" rows={rows} loaded={loaded} busy={busy} error={state.error} retry={reload}
      empty={<EmptyState icon="plug-line" title="Nothing here yet" detail="Plugins you add to Studio will be listed here."/>}/>
  </section></WorkspaceFrame>;
}

function WordCount({ check }: { check: ReturnType<typeof pluginsData>['check'] }) {
  const t = useT();
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState('');
  async function count() {
    const reply = await check(text);
    setAnswer(reply.ok ? t('Words: {count}', { count: reply.value.count }) : failureText(reply, t));
  }
  return <form onSubmit={event => { event.preventDefault(); void count(); }}>
    <TextArea label={t('Caption')} value={text} rows={3} onValueChange={({ value }) => { setText(value); setAnswer(''); }}/>
    <div className="section-actions">
      <Button type="submit" variant="secondary" disabled={!text.trim()}>{t('Count words')}</Button>
      <span role="status">{answer}</span>
    </div>
  </form>;
}
