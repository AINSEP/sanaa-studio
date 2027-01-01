import { useState } from 'react';
import { useT } from '@jini-ai/ui';
import { Button, TextArea } from '@jini-ai/ui-kit/react';
import { GuidanceText } from '../../shared/guidance-text.js';
import { InstalledList } from '../../shared/installed-list.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../../shared/page-chrome.js';
import { useSection, type SectionSession } from '../../shared/use-section.js';
import { skillsData } from './data.js';

const exampleName = (markdown: string) => /^name:\s*(.+)$/m.exec(markdown)?.[1] ?? 'skill';

export function SkillsPage({ session }: { session: SectionSession }) {
  const t = useT();
  const { data, state, loaded, busy, act, reload } = useSection(session, skillsData);
  const [markdown, setMarkdown] = useState('');
  async function add() {
    if (await act(() => data.add(markdown), t('Skill added.'))) setMarkdown('');
  }
  const rows = state.rows.map(row => ({
    id: row.toolId, name: row.name, description: row.description,
    toggle: { on: row.enabled, change: (on: boolean) => void act(() => data.setEnabled(row.toolId, on)) },
    remove: () => void act(() => data.remove(row.toolId)),
    details: row.enabled ? { label: 'Read', content: () => <GuidanceText read={file => data.read(row.toolId, file)}/> } : undefined,
  }));
  return <WorkspaceFrame><section className="page studio-section">
    <PageHeader title="Skills"/>
    <p className="studio-section-intro">{t('Skills are saved instructions.')}</p>
    <form className="panel section-add" onSubmit={event => { event.preventDefault(); void add(); }}>
      <h2>{t('Add a skill')}</h2>
      <TextArea label={t('Skill text (SKILL.md)')} value={markdown} rows={6} onValueChange={({ value }) => setMarkdown(value)}
        placeholder={t('Paste the text of a SKILL.md file')}/>
      <div className="section-actions">
        <Button type="submit" className="button-primary" disabled={busy || !markdown.trim()}>{t('Add skill')}</Button>
        {data.examples.map(text => <Button key={text} variant="secondary" onPress={() => setMarkdown(text)}>
          {t('Use example: {name}', { name: exampleName(text) })}</Button>)}
      </div>
    </form>
    <InstalledList label="Skills" rows={rows} loaded={loaded} busy={busy} error={state.error} retry={reload}
      empty={<EmptyState icon="sparkling-line" title="Nothing here yet" detail="Instructions you save for the AI to reuse will be listed here."/>}/>
  </section></WorkspaceFrame>;
}
