import { Button } from '@jini-ai/ui-kit/react';
import { asset, craftFinalStates, craftJob, isNativeCraftAsset, type Asset, type CraftJob, type MediaKind, type ModulePageProps, type ModuleViewHost } from '@sanaa/contracts';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { useFollowJob } from '../shared/job-follower.js';
import { field, Fields, listResponse, SelectEntity } from '../shared/controls.js';
import { PageHeader } from '../shared/page-chrome.js';

const assets = listResponse(asset);
const details = z.object({ details: z.string() });
const filmFormats = ['h264', 'prores', 'dnxhr', 'mjpeg'] as const;
const animationFormats = ['png', 'gif', 'apng', 'webp'] as const;
const formatLabels = { h264: 'H.264', prores: 'ProRes', dnxhr: 'DNxHR', mjpeg: 'Motion JPEG', png: 'PNG', gif: 'GIF', apng: 'APNG', webp: 'WebP' };

type Target = { assetId: string; id: string; format: string };
type Page = {
  host: ModuleViewHost; title: string; kind: MediaKind; useAsset?(asset: Asset): boolean; formats: readonly (keyof typeof formatLabels)[];
  jobTool: string; inspect?(assetId: string): Promise<unknown>; exportAsset(input: Target): Promise<unknown>; switchSource?: React.ReactNode;
};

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
    inspect={assetId => host.read('anim.inspect', { assetId })} exportAsset={input => host.invoke('anim.export', input)}/>;
}

function CraftPage(page: Page) {
  const listing = useAssets(page);
  const actions = useCraftActions(page);
  return <section className="page">
    <PageHeader title={page.title}/>
    <CraftPanel page={page} listing={listing} actions={actions}/>
  </section>;
}

export function CraftPanel({ page, listing, actions }: {
  page: Pick<Page, 'host' | 'formats' | 'switchSource' | 'inspect'>;
  listing: ReturnType<typeof useAssets>; actions: ReturnType<typeof useCraftActions>;
}) {
  const { host: { t }, formats, switchSource } = page;
  const { items, next, loadMore } = listing;
  const { inspectAsset, inspectResult, exportAsset, job } = actions;
  return <div className="panel">
    {switchSource}
    {page.inspect && <Fields button="Inspect asset" onSubmit={inspectAsset}>
      <SelectEntity label="Library asset to inspect" name="craft-inspect-asset" values={items}/>
    </Fields>}
    <Fields button="Export to Library" onSubmit={exportAsset} primary>
      <SelectEntity label="Library asset to export" name="craft-export-asset" values={items}/>
      <label>{t('Format')}<select name="format">{formats.map(format => <option key={format} value={format}>{t(formatLabels[format])}</option>)}</select></label>
    </Fields>
    {next && <Button variant="secondary" agentHandle="craft-next-page" onPress={loadMore}>{t('Next page')}</Button>}
    {job && <CraftResult job={job} t={t}/>}
    {inspectResult && <details>
      <summary>{t('Inspection result')}</summary>
      <pre className="inspector-hint" tabIndex={0} role="region" aria-label={t('Inspection result')}
        style={{ maxHeight: '20rem', overflow: 'auto', whiteSpace: 'pre-wrap' }}>{inspectResult}</pre>
    </details>}
  </div>;
}

function useAssets({ host, kind, useAsset }: Page) {
  const [items, setItems] = useState<Asset[]>([]);
  const [next, setNext] = useState<string>();
  useEffect(() => {
    void loadAssets({ host, kind }).then(page => { if (page) { setItems(page.items); setNext(page.next); } });
  }, [host, kind]);
  const loadMore = async () => {
    if (!next) return;
    const page = await loadAssets({ host, kind, after: next });
    if (!page) return;
    setItems(current => [...new Map([...current, ...page.items].map(item => [item.id, item])).values()]);
    setNext(page.next);
  };
  return { items: useAsset ? items.filter(useAsset) : items, next, loadMore };
}

async function loadAssets({ host, kind, after }: { host: ModuleViewHost; kind: MediaKind; after?: string }) {
  return assets.safeParse(await host.read('library.list', { kind, after })).data;
}

function useCraftActions({ host, jobTool, inspect, exportAsset }: Page) {
  const [inspectResult, setInspectResult] = useState('');
  const [job, setJob] = useState<CraftJob>();
  const id = job && !craftFinalStates.includes(job.state) ? job.id : undefined;
  useFollowJob({ follow: host.followJob, tool: jobTool, id, seed: job, onUpdate: value => {
    const parsed = craftJobView.safeParse(value).data;
    if (parsed) setJob(current => current?.id === parsed.id ? parsed : current);
  } });
  return {
    inspectResult, job,
    async inspectAsset(data: FormData) {
      const output = await inspect?.(field(data, 'craft-inspect-asset'));
      setInspectResult(details.safeParse(output).data?.details ?? '');
    },
    async exportAsset(data: FormData) {
      const output = await exportAsset({ id: crypto.randomUUID(), assetId: field(data, 'craft-export-asset'), format: field(data, 'format') });
      const parsed = craftJobView.safeParse(output);
      if (parsed.success) setJob(parsed.data);
    },
  };
}

const craftJobView = craftJob.loose();
const states = { queued: 'Queued', running: 'Running', succeeded: 'Saved to Library.', failed: 'Failed', cancelled: 'Cancelled' };

function CraftResult({ job, t }: { job: CraftJob; t: ModuleViewHost['t'] }) {
  return <div role="status">
    <p>{t(states[job.state])}</p>
    {!craftFinalStates.includes(job.state) && <progress aria-label={t('Export progress')} max={1} value={job.progress ?? undefined}/>}
    {job.message && <p>{job.message}</p>}
    {job.errorId && <p>{t('Error reference')} {job.errorId}</p>}
    {job.notices.map(notice => <p key={notice}>{notice}</p>)}
  </div>;
}
