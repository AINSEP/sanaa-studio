import { useState, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { isModulePath, type CraftEditorPage, type EngineJob, type RouteTable } from '@sanaa/contracts';
import { megabytes } from '../pages/ModulesPage.js';
import type { Session } from '../shared/hooks.js';
import { Tabs } from '../shared/tabs.js';
import { DocumentActions, type EditorsByModule } from './documents.js';
import { useEditorFiles } from './files.js';
import { useDocumentActions, useEditorPageContext } from './hooks.js';
import { useAbsentEditor, useEditorSession } from './live.js';
import type { EditorPanel, EditorTab } from './panel.js';

type Props = {
  path: string | undefined; table: Pick<RouteTable, 'match'>; panel: EditorPanel; session: Session; documents: EditorsByModule;
};

/**
 * Editors stay mounted once opened and are only hidden afterwards: a frame that is moved or removed reloads and loses
 * the open document. A frame goes away only when its module's page leaves the registry.
 */
export function EditorFrames({ path, table, panel, session, documents }: Props) {
  const [opened, setOpened] = useState<readonly string[]>([]);
  if (panel.site && path && !opened.includes(path)) setOpened([...opened, path]);
  return <>{opened.map(route => {
    const match = table.match(route)?.route;
    return match?.editor && <EditorFrame key={route} site={match.editor} title={match.label}
      active={path === route} panel={panel} session={session} documents={documents[match.editor.moduleId]}/>;
  })}{path && opened.includes(path) && isModulePath(path) && <EditorPageContext api={session.api} route={path}/>}</>;
}

function EditorPageContext({ api, route }: Parameters<typeof useEditorPageContext>[0]) {
  useEditorPageContext({ api, route });
  return null;
}

type FrameProps = {
  site: CraftEditorPage; title: string; active: boolean; panel: EditorPanel; session: Session; documents: EditorsByModule[string] | undefined;
};

const editorTabs = [
  { id: 'controls', label: 'Controls', icon: 'equalizer-line' },
  { id: 'ai', label: 'AI', icon: 'sparkling-2-line' },
] as const satisfies readonly { id: EditorTab; label: string; icon: string }[];

/** The tabs sit above the panel column. Their panels are empty: the column itself is the editor or the chat. */
const tabColumn = ({ list, panels }: { list: ReactNode; panels: ReactNode }) => <div className="studio-editor-tabs">{list}{panels}</div>;

function EditorFrame({ site, title, active, panel, session, documents }: FrameProps) {
  const t = useT();
  const model = useEditorFiles(site, session);
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const actions = useDocumentActions(site.moduleId, documents, session);
  const loading = useEditorSession(site, frame, { api: session.api, load: documents?.driver, save: actions.save, exported: actions.exported });
  useAbsentEditor(site.moduleId, model.files === 'absent');
  const beside = panel.assistant && site.panel.place === 'beside';
  return <section className="studio-editor" data-active={active} data-beside={beside} inert={!active} aria-label={t(title)}
    style={{ '--studio-editor-panel': site.panel.width + 'px' } as CSSProperties}>
    <div className="studio-editor-bar">
      <span className="studio-editor-title">{t(title)}</span>
      {model.files === 'ready' && <DocumentActions documents={documents} session={session} actions={actions}/>}
      <Tabs label="Editor panel" tabs={editorTabs} active={panel.tab} onSelect={panel.setTab} renderPanel={() => null} layout={tabColumn}/>
    </div>
    {model.files === 'ready'
      ? <iframe ref={setFrame} className="studio-editor-frame" title={t(title)} src={model.source} allow="fullscreen; clipboard-read; clipboard-write"/>
      : <EditorMissing site={site} model={model}/>}
    {model.files === 'ready' && loading && <p className="studio-editor-loading" role="status">{t('Loading the editor…')}</p>}
  </section>;
}

function EditorMissing({ site, model }: { site: CraftEditorPage; model: ReturnType<typeof useEditorFiles> }) {
  const t = useT();
  if (model.files === 'checking') return <p className="studio-editor-missing">{t('Checking the editor…')}</p>;
  const running = model.job?.state === 'running';
  return <div className="studio-editor-missing">
    <p>{t('The editor is not installed yet.')}</p>
    <Button className="button-primary" agentHandle={'editor-install-' + site.moduleId} disabled={running}
      onPress={() => { void model.install(); }}>{t('Download editor')}</Button>
    {model.job && <DownloadState job={model.job}/>}
  </div>;
}

function DownloadState({ job }: { job: EngineJob }) {
  const t = useT();
  if (job.state === 'running') {
    return <p>{t('Downloading {done} of {total}', { done: megabytes(job.bytes), total: megabytes(job.total) })}</p>;
  }
  return job.message ? <p role="alert">{job.message}</p> : null;
}
