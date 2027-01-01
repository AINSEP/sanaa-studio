import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { LoadFailureNotice, useT } from '@jini-ai/ui';
import { Button, ConfirmDialog } from '@jini-ai/ui-kit/react';
import { engineJob, moduleListing, monitoringNotice, type EngineJob, type ModuleListing, type MonitoringError, type RouteTable } from '@sanaa/contracts';
import type { Session } from '../shared/hooks.js';
import { useHostReads, useMountedFollow } from '../shared/hooks.js';
import { engineJobTool, engineJobUpdate } from '../shared/engine-job.js';
import { EmptyState, PageHeader, WorkspaceFrame } from '../shared/page-chrome.js';

import { useModuleCatalog } from '../modules/catalog.js';
import { addressEvent } from '../shell/address.js';
import { followLink } from '../shell/follow-link.js';
import { modulePages } from '../shell/places.js';
import { CatalogFeedback } from '../modules/CatalogFeedback.js';
import { createModuleHashFocus } from '../modules/hash-focus.js';

const listings = z.array(moduleListing);
const noRefresh = () => undefined;
type Model = ReturnType<typeof useModules>;
/** Where each row finds its module's other pages, and how Studio opens one. */
export type ModuleLinks = { table: Pick<RouteTable, 'sidebar' | 'get'>; go(address: string): void };

/** Whole megabytes, as the download button and the Remove confirmation show them. */
export const megabytes = (bytes: number) => Math.round(bytes / 1_000_000) + ' MB';

/**
 * The owner's module catalog. Add and Remove run the owner-only lifecycle tools, then refresh the route registry at once.
 * Install follows the server's download and activation job through the job event stream. The job keeps running
 * when the owner leaves the page.
 */
export function useModules(session: Pick<Session, 'api' | 'invoke'>, changed: () => void) {
  const { api, invoke } = session;
  const { items, status, refresh, setItems } = useModuleCatalog(api);
  const [busy, setBusy] = useState<string>();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const settle = async (id: string, work: Promise<unknown>) => {
    setBusy(id);
    const next = listings.safeParse(await work).data;
    if (!mounted.current) return;
    setBusy(undefined);
    if (next) setItems(next);
    changed();
  };
  const onChanged = useRef(changed);
  onChanged.current = changed;
  const finish = useCallback(async (next: EngineJob) => {
    if (next.state !== 'succeeded' || !mounted.current) return;
    await refresh();
    if (mounted.current) onChanged.current();
  }, [refresh]);
  const { followJob } = useHostReads(api, noRefresh);
  const { follow, unchecked } = useEngineJobs(useMountedFollow(followJob), setItems, finish);
  const retry = useCallback(async () => {
    const next = await refresh();
    for (const item of next ?? []) if (item.engine?.state === 'installing' && item.engine.job) follow(item.engine.job);
  }, [refresh, follow]);
  useEffect(() => { void retry(); }, [retry]);
  return {
    items, status, retry, busy, unchecked,
    recheck: follow,
    add: (id: string) => settle(id, invoke('modules.install', { id })),
    remove: (id: string) => settle(id, invoke('modules.uninstall', { id })),
    install: async (id: string) => {
      const job = engineJob.safeParse(await invoke('modules.engine.install', { id })).data;
      if (mounted.current && job) follow(job);
    },
    cancel: async (jobId: string) => {
      const job = engineJob.safeParse(await invoke('modules.engine.cancel', { id: jobId })).data;
      if (mounted.current && job) { setItems(current => withJob(current, job)); void refresh(); }
    },
  };
}

function useEngineJobs(follow: ReturnType<typeof useMountedFollow>, setItems: ReturnType<typeof useModuleCatalog>['setItems'],
  finish: (job: EngineJob) => Promise<void>) {
  const following = useRef(new Set<string>());
  /** Downloads Studio cannot check right now, by job ID. They are still running as far as it knows. */
  const [unchecked, setUnchecked] = useState<Readonly<Record<string, MonitoringError | undefined>>>({});
  useEffect(() => () => following.current.clear(), []);
  const follower = useCallback((job: EngineJob) => {
    if (following.current.has(job.id)) return;
    setUnchecked(current => ({ ...current, [job.id]: undefined }));
    setItems(current => withJob(current, job));
    if (job.state !== 'running') return;
    following.current.add(job.id);
    const stop = follow(engineJobTool, job, value => {
      const next = engineJobUpdate.safeParse(value).data;
      setUnchecked(current => current[job.id] ? { ...current, [job.id]: undefined } : current);
      if (next) setItems(current => withJob(current, next));
      // A terminal update is followed by the shared refresh before we release this subscription.
      if (next && next.state !== 'running') queueMicrotask(() => {
        following.current.delete(job.id);
        stop();
        void finish(next);
      });
    }, error => {
      setUnchecked(current => ({ ...current, [job.id]: error }));
      // Release this subscription so that a retry can follow the same download again.
      queueMicrotask(() => {
        following.current.delete(job.id);
        stop();
      });
    });
  }, [follow, setItems, finish]);
  return { follow: follower, unchecked };
}

function withJob(items: ModuleListing[] | undefined, job: EngineJob) {
  return items?.map(item => item.id === job.moduleId && item.engine
    ? { ...item, engine: { ...item.engine, job, state: engineState(item, job) } }
    : item);
}

function engineState(item: ModuleListing, job: EngineJob): Engine['state'] {
  if (job.state === 'running') return 'installing';
  if (job.state === 'succeeded') return 'ready';
  return item.installed ? 'missing' : 'absent';
}

type ModulesPageProps = {
  useModulesHook?: typeof useModules; session: Pick<Session, 'api' | 'invoke'>; changed(): void; links?: ModuleLinks;
  /** Optional downloads that are not modules, listed above the catalog. */
  tools?: ReactNode;
};

export function ModulesPage({ session, changed, useModulesHook = useModules, links, tools }: ModulesPageProps) {
  const model = useModulesHook(session, changed);
  useHashFocus(model.items);
  const pages = links && modulePages(links.table);
  return <WorkspaceFrame><section className="page studio-modules">
    <PageHeader title="Modules" subtitle="Add optional tools to Studio. Modules are free, and removing one takes away everything it added."/>
    {tools}
    <CatalogFeedback status={model.status} retry={model.retry}/>
    {model.status === 'ready' && model.items?.length === 0 && <EmptyState icon="apps-2-add-line" title="No modules are available" detail="Optional modules appear here when this build includes them."/>}
    {!!model.items?.length && <ul className="module-list">{model.items.map(item =>
      <ModuleRow key={item.id} item={item} model={model}><ModuleTools pages={pages?.get(item.id)?.slice(1)} go={links?.go}/></ModuleRow>)}</ul>}
  </section></WorkspaceFrame>;
}

/** Plain links to the pages of a module that the module switchers do not list. */
function ModuleTools({ pages, go }: { pages?: readonly { path: string; label: string }[]; go?: ModuleLinks['go'] }) {
  const t = useT();
  if (!pages?.length || !go) return null;
  return <p className="module-meta">{pages.map(({ path, label }, index) => <Fragment key={path}>
    {index > 0 && ' · '}<a href={path} onClick={event => followLink(event, () => go(path))}>{t(label)}</a>
  </Fragment>)}</p>;
}

function ModuleRow({ item, model, children }: { item: ModuleListing; model: Model; children?: ReactNode }) {
  const t = useT();
  const engine = item.engine;
  return <li className="panel module-row" id={item.id} tabIndex={-1} data-agent-element={'module-' + item.id}>
    <div className="module-copy">
      <h2>{t(item.label)}</h2>
      <p>{t(item.description)}</p>
      <p className="module-meta">{t('Version')} {item.version} · {t('Free')} · {item.installed ? t('Installed') : t('Not installed')}</p>
      {engine && <EngineStatus engine={engine} installed={item.installed} model={model}/>}
      {children}
    </div>
    <ModuleActions item={item} model={model}/>
  </li>;
}

type Engine = NonNullable<ModuleListing['engine']>;

/** Focusing alone leaves a half-visible row where it is, so bring all of it, with its button, into view. */
function linkedRow(id: string) {
  const row = document.getElementById(id);
  return row && { focus: () => { row.focus(); row.scrollIntoView({ block: 'nearest' }); } };
}

/** The shell's Modules menu links to `/modules#<id>`; focus that row once the catalog has loaded, and on later hash changes. */
function useHashFocus(items?: ModuleListing[]) {
  const [focusRow] = useState(() => createModuleHashFocus(linkedRow));
  useEffect(() => { if (items) focusRow(location.hash); }, [items, focusRow]);
  useEffect(() => {
    const focus = () => focusRow(location.hash);
    // Studio's own navigation changes the hash without a hashchange event.
    for (const type of ['hashchange', addressEvent]) window.addEventListener(type, focus);
    return () => { for (const type of ['hashchange', addressEvent]) window.removeEventListener(type, focus); };
  }, [focusRow]);
}

/** The engine's state in words, its download progress, and why the last download stopped. */
function EngineStatus({ engine, installed, model }: { engine: Engine; installed: boolean; model: Model }) {
  const t = useT();
  const job = engine.job;
  return <div className="module-engine">
    <p className="module-meta">{engineNote(t, engine)}</p>
    {engine.state === 'installing' && <EngineProgress job={job}/>}
    <EngineUnchecked job={job} model={model}/>
    <EngineNotices notices={engine.notices}/>
    {job && (engine.state !== 'ready' || !installed) && <JobOutcome job={job}/>}
  </div>;
}

function EngineProgress({ job }: { job?: EngineJob }) {
  const t = useT();
  if (job?.state !== 'running') return null;
  return <>
    <progress value={job.bytes} max={job.total || 1} aria-label={t('Engine download')}/>
    <p className="module-meta">{phaseLabel(t, job)}</p>
  </>;
}

/** Says so when a running download cannot be checked right now. */
function EngineUnchecked({ job, model }: { job?: EngineJob; model: Model }) {
  const t = useT();
  const unchecked = job?.state === 'running' ? model.unchecked?.[job.id] : undefined;
  if (!job || !unchecked) return null;
  return <LoadFailureNotice {...monitoringNotice(t, unchecked, () => model.recheck(job))}/>;
}

function EngineNotices({ notices }: { notices: Engine['notices'] }) {
  const t = useT();
  if (!notices?.length) return null;
  return <details>
    <summary>{t('License notices')}</summary>
    {notices.map(notice => <details key={notice.name}><summary>{notice.name}</summary><pre className="module-notice">{notice.text}</pre></details>)}
  </details>;
}

function JobOutcome({ job }: { job: EngineJob }) {
  const t = useT();
  if (job.state === 'cancelled') return <p className="module-meta">{job.message ?? t('The download was cancelled.')}</p>;
  if (job.state !== 'failed') return null;
  return <p className="module-error" role="alert">{job.message ?? t('The engine could not be installed.')}{job.errorId ? ' (' + job.errorId + ')' : ''}</p>;
}

type Translate = ReturnType<typeof useT>;

function engineNote(t: Translate, engine: Engine) {
  if (engine.state === 'ready') return t('Engine {version} installed', { version: engine.version });
  if (engine.state === 'custom') return t('Using a custom engine path set on this computer');
  if (engine.state === 'unavailable_platform') return engine.reason ?? t('The engine is not available on this platform yet');
  if (engine.state === 'missing') return t('The engine is missing. Install it again to use this module.');
  if (engine.state === 'installing') return t('Installing engine {version}', { version: engine.version });
  return t('Needs its engine program, a free {size} download', { size: megabytes(engine.sizeBytes ?? 0) });
}

function phaseLabel(t: Translate, job: EngineJob) {
  if (job.phase === 'downloading') return t('Downloading {done} of {total}', { done: megabytes(job.bytes), total: megabytes(job.total) });
  if (job.phase === 'verifying') return t('Checking the download');
  if (job.phase === 'unpacking') return t('Unpacking');
  if (job.phase === 'checking') return t('Checking the engine runs');
  if (job.phase === 'activating') return t('Enabling module');
  return t('Finishing');
}

/** Engines that still need downloading show Install; a running download shows Cancel; added modules can be removed. */
function ModuleActions({ item, model }: { item: ModuleListing; model: Model }) {
  const t = useT();
  const state = item.engine?.state;
  const job = item.engine?.job;
  if (state === 'installing' && job) {
    return <Button agentHandle={'module-cancel-' + item.id} variant="ghost" onPress={() => model.cancel(job.id)}>{t('Cancel')}</Button>;
  }
  const needsEngine = state === 'absent' || state === 'missing';
  return <div className="module-actions">
    {needsEngine && <InstallButton item={item} model={model}/>}
    {item.installed ? <RemoveButton item={item} model={model}/> : !needsEngine && <Button className="button-primary" agentHandle={'module-add-' + item.id}
      onPress={() => model.add(item.id)} disabled={model.busy !== undefined || state === 'unavailable_platform'}>{t('Add')}</Button>}
  </div>;
}

function InstallButton({ item, model }: { item: ModuleListing; model: Model }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const size = megabytes(item.engine?.sizeBytes ?? 0);
  const requestInstall = () => { setOpen(true); };
  const confirm = () => { setOpen(false); void model.install(item.id); };
  return <>
    <Button className={item.installed ? undefined : 'button-primary'} agentHandle={'module-install-' + item.id} onPress={requestInstall}
      disabled={model.busy !== undefined}>{t('Install ({size})', { size })}</Button>
    <ConfirmDialog open={open} className="studio-confirm" title={t('Install {module}?', { module: t(item.label) })}
      consequence={t('Studio will download {size} to install this module.', { size })} confirmLabel={t('Install')} cancelLabel={t('Cancel')}
      agentMayConfirm={false} onConfirm={confirm} onCancel={() => setOpen(false)}/>
  </>;
}

/** Remove asks first when it also deletes a downloaded engine, and says how much space that frees. */
function RemoveButton({ item, model }: { item: ModuleListing; model: Model }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const engine = item.engine;
  const frees = engine?.state === 'ready' && engine.unpackedBytes ? engine.unpackedBytes : undefined;
  const request = () => { if (frees) setOpen(true); else void model.remove(item.id); };
  const close = () => { setOpen(false); };
  const confirm = () => { setOpen(false); void model.remove(item.id); };
  return <>
    <Button agentHandle={'module-remove-' + item.id} variant="ghost" onPress={request} disabled={model.busy !== undefined}>{t('Remove')}</Button>
    {frees && <ConfirmDialog open={open} className="studio-confirm" title={t('Remove {module}?', { module: t(item.label) })}
      consequence={t('This removes the module and deletes its engine, freeing about {size}.', { size: megabytes(frees) })} tone="danger"
      confirmLabel={t('Remove')} cancelLabel={t('Cancel')} agentMayConfirm={false} onConfirm={confirm} onCancel={close}/>}
  </>;
}
