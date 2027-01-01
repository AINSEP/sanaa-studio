import { LoadFailureNotice } from '@jini-ai/ui';
import { Button } from '@jini-ai/ui-kit/react';
import { useCallback, useState, type ChangeEvent } from 'react';
import { craftFinalStates, monitoringNotice, type Asset, type ModuleViewHost } from '@sanaa/contracts';
import { documentJob } from '@sanaa/craft/document';
export { usePicker as useCraftAssets } from './craft-assets.js';
import { useFollowJob } from '../shared/job-follower.js';
import { LibraryProblem } from '../shared/library-problem.js';
import type { usePicker } from './craft-assets.js';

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

export function CraftAssetPicker({ t, library, items = library.items, value, select }: {
  t: ModuleViewHost['t']; library: ReturnType<typeof usePicker>;
  /** The loaded items this page accepts, when that is not all of them. */
  items?: readonly Asset[]; value: string; select(event: ChangeEvent<HTMLSelectElement>): void;
}) {
  return <>
    <label>{t('Library source')} <select value={value} onChange={select}>
      <option value="">{t('Choose a Library item')}</option>
      {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <LibraryProblem t={t} read={library.result} retry={library.retry}/>
    {library.more && library.result.state !== 'incomplete' && <Button variant="secondary" agentHandle="craft-load-more-library" onPress={library.more}>{t('Load more Library items')}</Button>}
  </>;
}

export function CraftJobStatus({ model, t }: { model: ReturnType<typeof useCraftJob>; t: ModuleViewHost['t'] }) {
  const { monitoring } = model;
  return <>
    <JobState model={model} t={t}/>
    {monitoring && <LoadFailureNotice {...monitoringNotice(t, monitoring, monitoring.retry)}/>}
  </>;
}

function JobState({ model, t }: { model: ReturnType<typeof useCraftJob>; t: ModuleViewHost['t'] }) {
  const { job } = model;
  if (model.busy) return <progress max={1} value={job?.progress ?? undefined} aria-label={t('Craft job progress')}/>;
  if (job?.state === 'succeeded') return <p role="status">{t('Saved to Library.')}</p>;
  if (job?.message) return <p role="status">{job.message}{job.errorId && ' (' + job.errorId + ')'}</p>;
  return null;
}
