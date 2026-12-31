import { Button } from '@jini-ai/ui-kit/react';
import { useCallback, useState, type ChangeEvent } from 'react';
import { craftFinalStates, type Asset, type ModuleViewHost } from '@sanaa/contracts';
import { documentJob } from '@sanaa/craft/document';
export { usePicker as useCraftAssets } from './craft-assets.js';
import { useFollowJob } from '../shared/job-follower.js';

const jobResult = documentJob;

export function useCraftJob(host: ModuleViewHost, statusTool: string) {
  const [job, setJob] = useState<ReturnType<typeof jobResult.parse>>();
  const [pending, setPending] = useState(false);
  const active = job !== undefined && !craftFinalStates.includes(job.state);
  const monitoring = useFollowJob({ follow: host.followJob, tool: statusTool, id: active ? job.id : undefined, seed: job, onUpdate: value => {
    const result = jobResult.safeParse(value).data;
    if (result) setJob(current => current?.id === result.id ? result : current);
  } });
  const start = useCallback(async (work: Promise<unknown>) => {
    setPending(true);
    try { setJob(jobResult.safeParse(await work).data); }
    finally { setPending(false); }
  }, []);
  return { monitoring, start, busy: pending || active, job, revision: job?.state === 'succeeded' ? job.id : undefined };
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
