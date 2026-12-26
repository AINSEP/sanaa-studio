import { Button } from '@jini-ai/ui-kit/react';
import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { asset, craftFinalStates, type Asset, type MediaKind, type ModuleViewHost } from '@sanaa/contracts';
import { documentJob } from '@sanaa/craft/document';
import { z } from 'zod';
import { useFollowJob } from '../shared/job-follower.js';

const libraryPage = z.object({ items: z.array(asset), next: z.string().nullable().optional() });
const jobResult = documentJob;

export function useCraftAssets(read: ModuleViewHost['read'], kind: MediaKind, revision: string | undefined) {
  const [page, setPage] = useState<{ kind: MediaKind; revision?: string; items: Asset[]; next?: string | null }>();
  const current = page?.kind === kind && page.revision === revision ? page : undefined;
  useEffect(() => {
    let live = true;
    void read('library.list', { kind, limit: 100 }).then(value => {
      if (live) setPage({ kind, revision, items: [], ...libraryPage.safeParse(value).data });
    });
    return () => { live = false; };
  }, [kind, read, revision]);
  const more = async () => {
    if (!current?.next) return;
    const next = libraryPage.safeParse(await read('library.list', { kind, limit: 100, after: current.next })).data;
    if (next) setPage(previous => previous === current ? { ...current, items: [...current.items, ...next.items], next: next.next } : previous);
  };
  return { items: current?.items ?? [], more: current?.next ? more : undefined };
}

export function useCraftJob(host: ModuleViewHost, statusTool: string) {
  const [job, setJob] = useState<ReturnType<typeof jobResult.parse>>();
  const [pending, setPending] = useState(false);
  const active = job !== undefined && !craftFinalStates.includes(job.state);
  useFollowJob({ follow: host.followJob, tool: statusTool, id: active ? job.id : undefined, seed: job, onUpdate: value => {
    const result = jobResult.safeParse(value).data;
    if (result) setJob(current => current?.id === result.id ? result : current);
  } });
  const start = useCallback(async (work: Promise<unknown>) => {
    setPending(true);
    try { setJob(jobResult.safeParse(await work).data); }
    finally { setPending(false); }
  }, []);
  return { start, busy: pending || active, job, revision: job?.state === 'succeeded' ? job.id : undefined };
}

export function CraftAssetPicker({ t, items, value, select, more }: {
  t: ModuleViewHost['t']; items: readonly Asset[]; value: string;
  select(event: ChangeEvent<HTMLSelectElement>): void; more?(): void;
}) {
  return <>
    <label>{t('Library source')} <select value={value} onChange={select}>
      <option value="">{t('Choose a Library item')}</option>
      {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {more && <Button variant="secondary" agentHandle="craft-load-more-library" onPress={more}>{t('Load more Library items')}</Button>}
  </>;
}

export function CraftJobStatus({ model, t }: { model: ReturnType<typeof useCraftJob>; t: ModuleViewHost['t'] }) {
  const { job } = model;
  if (model.busy) return <progress max={1} value={job?.progress ?? undefined} aria-label={t('Craft job progress')}/>;
  if (job?.state === 'succeeded') return <p role="status">{t('Saved to Library.')}</p>;
  if (job?.message) return <p role="status">{job.message}{job.errorId && ' (' + job.errorId + ')'}</p>;
  return null;
}
