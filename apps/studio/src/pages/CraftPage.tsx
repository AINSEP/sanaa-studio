import { LoadFailureNotice } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { asset, isNativeCraftAsset, monitoringNotice, type Asset, type MediaKind, type ModulePageProps, type ModuleViewHost } from '@sanaa/contracts';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { field, Fields, SelectEntity } from '../shared/controls.js';
import { LibraryProblem } from '../shared/library-problem.js';
import { PageHeader } from '../shared/page-chrome.js';
import { usePicker } from './craft-assets.js';
import { jobRunning, useCraftJob, type CraftJobView } from './craft-job.js';

const details = z.object({ details: z.string() });
const filmFormats = ['h264', 'prores', 'dnxhr', 'mjpeg'] as const;
const animationFormats = ['png', 'gif', 'apng', 'webp'] as const;
const formatLabels = { h264: 'H.264', prores: 'ProRes', dnxhr: 'DNxHR', mjpeg: 'Motion JPEG', png: 'PNG', gif: 'GIF', apng: 'APNG', webp: 'WebP' };

type Target = { assetId: string; id: string; format: string };
type Page = {
  host: ModuleViewHost; title: string; kind: MediaKind; useAsset?(asset: Asset): boolean; formats: readonly (keyof typeof formatLabels)[];
  jobTool: string; inspect?(assetId: string): Promise<unknown>; exportAsset(input: Target): Promise<unknown>; switchSource?: React.ReactNode;
  /** Starts a new document with no source. Only modules whose pages cannot otherwise make one offer it. */
  create?(input: NewDocumentInput): Promise<unknown>;
};
type NewDocumentInput = { id: string; name?: string; width?: number; height?: number; fps?: number };

export function FilmCraftPage({ host }: ModulePageProps) {
  const [project, setProject] = useState(false);
  const switchSource = () => setProject(current => !current);
  const { t } = host;
  return <CraftPage key={String(project)} host={host} title="FilmCraft" kind={project ? 'project' : 'video'} formats={filmFormats}
    useAsset={project ? isFilmProject : undefined} jobTool="film.job.get"
    switchSource={<Button variant="secondary" agentHandle="film-switch-source" onPress={switchSource}>{t(project ? 'Choose a video instead' : 'Choose a project instead')}</Button>}
    inspect={project ? undefined : assetId => host.read('film.inspect', { assetId })}
    exportAsset={input => project ? host.invoke('film.export', input) : host.invoke('film.transcode', input)}/>;
}

function isFilmProject(item: Asset) {
  return item.mime === 'application/vnd.otio+json' || isNativeCraftAsset(item, 'filmcraft');
}
function isAnimation(item: Asset) { return isNativeCraftAsset(item, 'anicraft'); }

export function AniCraftPage({ host }: ModulePageProps) {
  return <CraftPage host={host} title="AniCraft" kind="project" formats={animationFormats} useAsset={isAnimation} jobTool="anim.job.get"
    inspect={assetId => host.read('anim.inspect', { assetId })} exportAsset={input => host.invoke('anim.export', input)}
    create={input => host.invoke('anim.create', input)}/>;
}

function CraftPage(page: Page) {
  const actions = useCraftActions(page);
  const listing = useAssets(page, actions.created);
  return <section className="page">
    <PageHeader title={page.title}/>
    <CraftPanel page={page} listing={listing} actions={actions}/>
  </section>;
}

export function CraftPanel({ page, listing, actions }: {
  page: Pick<Page, 'host' | 'formats' | 'switchSource' | 'inspect' | 'create'>;
  listing: ReturnType<typeof useAssets>; actions: ReturnType<typeof useCraftActions>;
}) {
  const { host: { t }, formats, switchSource } = page;
  const { items, next, loadMore, result, retry } = listing;
  const { inspectAsset, inspectResult, exportAsset, createDocument, job, monitoring } = actions;
  return <div className="panel">
    {switchSource}
    {page.create && <NewAnimation createDocument={createDocument} t={t}/>}
    {page.inspect && <Fields button="Inspect asset" onSubmit={inspectAsset}>
      <SelectEntity label="Library asset to inspect" name="craft-inspect-asset" values={items}/>
    </Fields>}
    <Fields button="Export to Library" onSubmit={exportAsset} primary>
      <SelectEntity label="Library asset to export" name="craft-export-asset" values={items}/>
      <label>{t('Format')}<select name="format">{formats.map(format => <option key={format} value={format}>{t(formatLabels[format])}</option>)}</select></label>
    </Fields>
    <LibraryProblem t={t} read={result} retry={retry}/>
    {next && <Button variant="secondary" agentHandle="craft-next-page" onPress={loadMore}>{t('Next page')}</Button>}
    {job && <CraftResult job={job} t={t}/>}
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
    {inspectResult && <details>
      <summary>{t('Inspection result')}</summary>
      <pre className="inspector-hint" tabIndex={0} role="region" aria-label={t('Inspection result')}
        style={{ maxHeight: '20rem', overflow: 'auto', whiteSpace: 'pre-wrap' }}>{inspectResult}</pre>
    </details>}
  </div>;
}

function NewAnimation({ createDocument, t }: { createDocument(data: FormData): void; t: ModuleViewHost['t'] }) {
  return <Fields title="New animation" button="Create animation" onSubmit={createDocument}>
    <label>{t('Name')}<input name="name" maxLength={120}/></label>
    <label>{t('Width')}<input name="width" type="number" min={1} max={8192} step={1}/></label>
    <label>{t('Height')}<input name="height" type="number" min={1} max={8192} step={1}/></label>
    <label>{t('Frames per second')}<input name="fps" type="number" min={1} max={120} step="any"/></label>
  </Fields>;
}

/** A blank field is left out, so the engine's own default applies. */
function newDocumentInput(data: FormData): NewDocumentInput {
  const name = field(data, 'name');
  const numbers = ['width', 'height', 'fps'].flatMap(key => field(data, key) ? [[key, Number(field(data, key))]] : []);
  return { id: crypto.randomUUID(), ...(name ? { name } : {}), ...Object.fromEntries(numbers) };
}

/** `created` is a document made on this page: it is listed even when it falls outside the loaded Library pages. */
function useAssets({ host, kind, useAsset }: Page, created?: string) {
  const { items: listed, more, result, retry } = usePicker(host.read, kind);
  const [made, setMade] = useState<readonly Asset[]>([]);
  useEffect(() => {
    if (!created) return;
    void host.read('asset.get', { id: created }).then(value => {
      const found = asset.safeParse(value).data;
      if (found) setMade(current => [found, ...current.filter(item => item.id !== found.id)]);
    });
  }, [host, created]);
  const items = [...made, ...listed.filter(item => !made.some(({ id }) => id === item.id))];
  return {
    items: useAsset ? items.filter(useAsset) : items, next: Boolean(more) && result.state !== 'incomplete',
    loadMore: () => more?.(), result, retry,
  };
}

function useCraftActions({ host, jobTool, inspect, exportAsset, create }: Page) {
  const [inspectResult, setInspectResult] = useState('');
  const { job, monitoring, start } = useCraftJob(host, jobTool);
  const created = useCreated(job);
  return {
    ...(monitoring ? { monitoring } : {}), inspectResult, job, created,
    async inspectAsset(data: FormData) {
      const output = await inspect?.(field(data, 'craft-inspect-asset'));
      setInspectResult(details.safeParse(output).data?.details ?? '');
    },
    async exportAsset(data: FormData) {
      const target = { id: crypto.randomUUID(), assetId: field(data, 'craft-export-asset'), format: field(data, 'format') };
      await start(() => exportAsset(target));
    },
    async createDocument(data: FormData) {
      const input = newDocumentInput(data);
      await start(async () => create?.(input));
    },
  };
}

/** The newest document a create job on this page has saved, kept while later jobs run. */
function useCreated(job: CraftJobView | undefined) {
  const [created, setCreated] = useState<string>();
  const made = job && isCreate(job) ? job.resultAssetIds[0] : undefined;
  if (made && made !== created) setCreated(made);
  return created;
}
const isCreate = (job: CraftJobView) => job.operation.endsWith('.create');

const states = { queued: 'Queued', running: 'Running', succeeded: 'Saved to Library.', failed: 'Failed', cancelled: 'Cancelled' };

function CraftResult({ job, t }: { job: CraftJobView; t: ModuleViewHost['t'] }) {
  return <div role="status">
    <p>{t(states[job.state])}</p>
    {jobRunning(job) && <progress aria-label={t(isCreate(job) ? 'Creation progress' : 'Export progress')} max={1} value={job.progress ?? undefined}/>}
    {job.message && <p>{job.message}</p>}
    {job.errorId && <p>{t('Error reference')} {job.errorId}</p>}
    {job.notices.map(notice => <p key={notice}>{notice}</p>)}
  </div>;
}
