import { Button } from '@jini-ai/ui-kit/react';
import { useEffect, useState, type ChangeEvent } from 'react';
import { asset, craftFinalStates, craftJob, type Asset, type CraftJob, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import './craft-pages.css';
import { useFollowJob } from '../shared/job-follower.js';
import { assetUrl } from '../shared/api.js';
import { z } from 'zod';

const listing = z.object({ items: z.array(asset), next: z.string().optional() });
type Picker = {
  host: ModuleViewHost; value: string; choose(id: string): void; label: string;
  kind?: MediaKind; matches(asset: Asset): boolean;
};

export function CraftAssetPicker({ host, value, choose, label, kind, matches }: Picker) {
  const { t, read } = host;
  const [items, setItems] = useState<Asset[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    void read('library.list', { kind, limit: 100 }).then(value => {
      if (!active) return;
      const first = listing.safeParse(value);
      setItems(first.data?.items ?? []);
      setNext(first.data?.next ?? null);
      setLoading(false);
    });
    return () => { active = false; };
  }, [kind, read]);
  const chooseAsset = (event: ChangeEvent<HTMLSelectElement>) => choose(event.currentTarget.value);
  const loadMore = async () => {
    setLoading(true);
    const result = listing.safeParse(await read('library.list', { kind, limit: 100, after: next ?? undefined }));
    if (result.success) {
      setItems(prior => [...prior, ...result.data.items]);
      setNext(result.data.next ?? null);
    }
    setLoading(false);
  };
  return <>
    <label>{t(label)}<select required value={value} onChange={chooseAsset}>
      <option value="">{t(loading ? 'Loading media…' : 'Choose from the Library')}</option>
      {items.filter(matches).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {next && <Button variant="secondary" agentHandle="craft-load-more-media" className="button" disabled={loading} onPress={loadMore}>{t('More from the Library')}</Button>}
  </>;
}

export function useCraftJob(host: ModuleViewHost, tool: string) {
  const [job, setJob] = useState<CraftJob>();
  const [starting, setStarting] = useState(false);
  const running = job !== undefined && !craftFinalStates.includes(job.state);
  useFollowJob({ follow: host.followJob, tool, id: running ? job.id : undefined, seed: job, onUpdate: value => {
    const parsed = craftJob.loose().safeParse(value).data;
    if (parsed) setJob(current => current?.id === parsed.id ? parsed : current);
  } });
  function update(value: unknown) {
    const parsed = craftJob.loose().safeParse(value);
    if (parsed.success) setJob(parsed.data);
  }
  return {
    job, busy: starting || running,
    async start(run: () => Promise<unknown>) {
      setStarting(true);
      try { update(await run()); }
      finally { setStarting(false); }
    },
  };
}

export function CraftJobStatus({ job, host, cancel }: { job?: CraftJob; host: ModuleViewHost; cancel(id: string): void }) {
  if (!job) return null;
  const { t } = host;
  const running = !craftFinalStates.includes(job.state);
  const stop = () => cancel(job.id);
  return <div className="notice" role="status">
    <p>{t(jobLabels[job.state])}</p>
    {running && <><progress aria-label={t('Edit progress')} max={1} value={job.progress ?? undefined}/><Button variant="secondary" agentHandle="craft-cancel-edit" className="button" onPress={stop}>{t('Cancel edit')}</Button></>}
    {job.message && <p>{t(job.message)}{job.errorId && ' (' + job.errorId + ')'}</p>}
    {job.notices.map(notice => <p key={notice}>{t(notice)}</p>)}
    {job.resultAssetIds.map(id => <CraftDownload key={id} id={id} host={host}/>)}
  </div>;
}

const jobLabels: Record<CraftJob['state'], string> = {
  queued: 'Edit queued', running: 'Editing…', succeeded: 'Saved to Library.', failed: 'Edit failed', cancelled: 'Edit cancelled',
};

function CraftDownload({ id, host: { t, read } }: { id: string; host: ModuleViewHost }) {
  const [name, setName] = useState<string>();
  useEffect(() => {
    let active = true;
    void read('asset.get', { id }).then(value => {
      if (active) setName(asset.safeParse(value).data?.name);
    });
    return () => { active = false; };
  }, [id, read]);
  return name && <a href={assetUrl(id)} download={name}>{t('Download result')}</a>;
}
