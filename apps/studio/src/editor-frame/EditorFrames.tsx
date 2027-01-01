import { useEffect, useState } from 'react';
import { LoadFailureNotice, useT } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { isModulePath, type CraftEditorPage, type EngineJob, type RouteTable, monitoringNotice } from '@sanaa/contracts';
import { megabytes } from '../pages/ModulesPage.js';
import { claimStudioTab } from '../shared/studio-tab.js';
import type { Session } from '../shared/hooks.js';
import { useEditorCrashes } from './crashes/index.js';
import { LibraryPublisher, type EditorsByModule } from './documents.js';
import { useEditorFiles } from './files.js';
import { useDocumentActions, useEditorPageContext } from './hooks.js';
import { useAbsentEditor, useEditorSession } from './live.js';
import type { EditorPanel } from './panel.js';
import { clearPlace, publishPlace } from './place.js';
import { useEditorScheme, useEditorSource } from './startup-theme.js';
import { ReloadNotice, useEditorGeneration, useThemeReload, useTouched } from './reload.js';
import { useStudioScheme } from './theme.js';
import { useFittedFrameStyle } from './zoom.js';

// Only where there is a page to style: the tests load this module in Node, which cannot import a stylesheet.
if (typeof document !== 'undefined') void import('./editor-frame.css');

type Props = {
  path: string | undefined; table: Pick<RouteTable, 'match'>; panel: Pick<EditorPanel, 'site'>; session: Session; documents: EditorsByModule;
  /** The chat is beside or over the editor now: false while Controls shows, or on a narrow window. */
  chat: boolean;
  /** Which side of the right column is chosen. */
  side: 'ai' | 'controls';
};

/**
 * Editors stay mounted once opened and are only hidden afterwards: a frame that is moved or removed reloads and loses
 * the open document. A frame goes away only when its module's page leaves the registry.
 */
export function EditorFrames({ path, table, panel, session, documents, chat, side }: Props) {
  const [opened, setOpened] = useState<readonly string[]>([]);
  if (panel.site && path && !opened.includes(path)) setOpened([...opened, path]);
  return <>{opened.map(route => {
    const match = table.match(route)?.route;
    return match?.editor && <EditorFrame key={route} site={match.editor} title={match.label}
      active={path === route} chat={chat} side={side} session={session} documents={documents[match.editor.moduleId]}/>;
  })}{path && opened.includes(path) && isModulePath(path) && <EditorPageContext api={session.api} route={path}/>}</>;
}

function EditorPageContext({ api, route }: Parameters<typeof useEditorPageContext>[0]) {
  useEditorPageContext({ api, route });
  return null;
}

type FrameProps = {
  site: CraftEditorPage; title: string; active: boolean; chat: boolean; side: Props['side']; session: Session;
  documents: EditorsByModule[string] | undefined;
};

function EditorFrame({ site, title, active, chat, side, session, documents }: FrameProps) {
  const t = useT();
  const model = useEditorFiles(site, session);
  const install = model.files === 'ready';
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const [row, setRow] = useState<HTMLElement | null>(null);
  useFrameFocus(frame, active);
  useEditorCrashes(frame, site);
  // A frame that goes away takes its report with it.
  useEffect(() => () => clearPlace(site.moduleId), [site.moduleId]);
  const actions = useDocumentActions(site.moduleId, documents, session);
  const editor = useEditorGeneration(site.moduleId);
  const { touched, touch } = useTouched(frame);
  const reload = useThemeReload({
    moduleId: site.moduleId, session, documents, active, editorScheme: useEditorScheme(site.moduleId), editor, touched,
  });
  const loading = useEditorSession(site, frame, {
    api: session.api, label: t(title), load: documents?.driver, save: actions.save, exported: actions.exported,
    panel: next => { publishPlace(site.moduleId, next); }, opened: editor.ready, touch,
  });
  useAbsentEditor(site.moduleId, model.files === 'absent');
  const style = useFittedFrameStyle(site, row, chat);
  return <section ref={setRow} className="studio-editor" data-dark={!site.light || undefined} data-active={active} data-side={side} inert={!active} aria-label={t(title)}
    style={style}>
    <EditorContent site={site} model={model} refFrame={setFrame} title={t(title)} startupTheme={documents?.startupTheme}
      generation={editor.generation}/>
    <ReloadNotice model={reload}/>
    {install && loading && <p className="studio-editor-loading" role="status">{t('Loading the editor…')}</p>}
    {install && documents && <LibraryPublisher moduleId={site.moduleId} documents={documents} session={session} actions={actions}/>}
  </section>;
}

function EditorContent({ site, model, refFrame, title, startupTheme, generation }: {
  site: CraftEditorPage; model: ReturnType<typeof useEditorFiles>; refFrame(frame: HTMLIFrameElement | null): void;
  title: string; startupTheme: NonNullable<FrameProps['documents']>['startupTheme']; generation: number | undefined;
}) {
  const ready = model.files === 'ready';
  const source = useEditorSource({ moduleId: site.moduleId, generation }, ready && generation !== undefined ? model.source : undefined, startupTheme);
  const editorScheme = useEditorScheme(site.moduleId);
  const studioScheme = useStudioScheme();
  const colorScheme = site.light ? editorScheme ?? studioScheme : 'dark';
  if (!ready) return <EditorMissing site={site} model={model}/>;
  if (!source) return null;
  // Named by label, not `title`: the shell turns titles into tooltips, which would float over the whole editor.
  return <iframe ref={refFrame} onFocus={claimStudioTab} className="studio-editor-frame" aria-label={title}
    src={source} style={{ colorScheme }} allow="fullscreen; clipboard-read; clipboard-write"/>;
}

function useFrameFocus(frame: HTMLIFrameElement | null, active: boolean) {
  useEffect(() => {
    if (!frame || !active) return;
    let child: Window | null = null;
    const listen = (change: 'addEventListener' | 'removeEventListener') => {
      // The browser's own error page is another origin, which refuses both.
      try { for (const type of ['focus', 'focusin']) child?.[change](type, claimStudioTab); }
      catch { child = null; }
    };
    const detach = () => { listen('removeEventListener'); };
    function attach() {
      detach();
      child = frame!.contentWindow;
      listen('addEventListener');
    }
    attach();
    frame.addEventListener('load', attach);
    return () => { frame.removeEventListener('load', attach); detach(); };
  }, [frame, active]);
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
    {model.monitoring && <LoadFailureNotice {...monitoringNotice(t, model.monitoring, model.monitoring.retry)}/>}
  </div>;
}

function DownloadState({ job }: { job: EngineJob }) {
  const t = useT();
  if (job.state === 'running') {
    return <p>{t('Downloading {done} of {total}', { done: megabytes(job.bytes), total: megabytes(job.total) })}</p>;
  }
  return job.message ? <p role="alert">{job.message}</p> : null;
}
