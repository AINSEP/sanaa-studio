import { useRef, useState, type ChangeEvent } from 'react';
import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { GuidanceText } from '../../shared/guidance-text.js';
import { InstalledList } from '../../shared/installed-list.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { useSection, type SectionSession } from '../../shared/use-section.js';
import { readArchive } from './archive.js';
import { agentPluginsData } from './data.js';

type Data = ReturnType<typeof agentPluginsData>;

export function AgentPluginsPage({ session }: { session: SectionSession }) {
  const t = useT();
  const { data, state, loaded, busy, act, reload } = useSection(session, agentPluginsData);
  const picker = useRef<HTMLInputElement>(null);
  const [example] = data.examples;
  const hasExample = state.rows.some(row => row.pluginId === example!.pluginId);
  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const archive = await readArchive(file);
    await act(() => data.install(archive.archiveBase64, archive.sha256), t('Agent plugin added.'));
  }
  const rows = state.rows.map(row => ({
    id: row.pluginId, name: row.pluginId, description: row.description,
    facts: row.version ? [t('Version {version}', { version: row.version })] : [],
    toggle: { on: row.enabled, change: (on: boolean) => void act(() => data.setEnabled(row.pluginId, on)) },
    remove: () => void act(() => data.remove(row)),
    details: row.enabled && row.skills.length
      ? { label: 'Read its instructions', content: () => <PluginSkills pluginId={row.pluginId} skills={row.skills} read={data.read}/> }
      : undefined,
  }));
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Agent Plugins"/>
    <p className="studio-section-intro">{t('Agent plugins give the AI new tools and know-how.')}</p>
    <section className="panel section-add">
      <h2>{t('Add an agent plugin')}</h2>
      <div className="section-actions">
        {loaded && !hasExample && <Button className="button-primary" disabled={busy}
          onPress={() => void act(data.installExample)}>{t('Add {name}', { name: example!.name })}</Button>}
        <Button variant="secondary" disabled={busy} onPress={() => picker.current?.click()}>{t('Add from a ZIP file')}</Button>
        <input ref={picker} type="file" name="agentPluginArchive" accept=".zip,application/zip" hidden onChange={event => void choose(event)}/>
      </div>
    </section>
    <InstalledList label="Agent Plugins" rows={rows} loaded={loaded} busy={busy} error={state.error} retry={reload}
      empty={<EmptyState icon="robot-2-line" title="Nothing here yet" detail="Agent plugins you add for the AI will be listed here."/>}/>
  </section></WorkspaceFrame>;
}

function PluginSkills({ pluginId, skills, read }: { pluginId: string; skills: readonly string[]; read: Data['read'] }) {
  const [skill, setSkill] = useState(skills[0]!);
  return <>
    {skills.length > 1 && <div className="section-actions">
      {skills.map(name => <Button key={name} variant="secondary" attrs={{ 'aria-pressed': skill === name }} onPress={() => setSkill(name)}>{name}</Button>)}
    </div>}
    <GuidanceText key={skill} read={file => read(pluginId, skill, file)}/>
  </>;
}
